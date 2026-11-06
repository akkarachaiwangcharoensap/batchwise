import { test, expect } from "@playwright/test";
for (const width of [390, 1280]) {
  test(`browse, benchmark filter, item and back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".tile")).toHaveCount(48);
    if (width < 900) {
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Filters" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(
        page.getByRole("button", { name: "Show 350 items" }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name: "Fresh 350", exact: true }),
      ).toBeFocused();
    }
    await page.getByRole("button", { name: /Below average/ }).click();
    if (width < 900)
      await page.getByRole("button", { name: "Show 350 items" }).click();
    await expect(page).toHaveURL(/comparison=below_benchmark/);
    await expect(page.locator(".benchmark-badge").first()).toContainText(
      "below StatCan avg",
    );
    await page.getByRole("button", { name: "Show 48 more" }).click();
    await expect(page.locator(".tile")).toHaveCount(96);
    await page.locator(".tile__link").first().click();
    await expect(
      page.getByRole("heading", { name: "Flyer price & market reference" }),
    ).toBeVisible();
    await expect(
      page.getByText("Statistics Canada average", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(page.locator(".tile")).toHaveCount(96);
    await page.screenshot({
      path: `test-results/browse-${width}.png`,
      fullPage: false,
    });
    // More than 200 results must remain reachable without changing the API cap.
    for (let n = 0; n < 3; n++) {
      await page.getByRole("button", { name: "Show 48 more" }).click();
      await expect(page.locator(".tile")).toHaveCount(144 + n * 48);
    }
    await expect(page.locator(".tile")).toHaveCount(240);
  });
}
test("background matching action reports its result", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Data ·", { exact: false }).click();
  await page
    .getByRole("button", { name: "Re-run matching", exact: true })
    .click();
  await expect(page.getByText(/matcher: done/)).toBeVisible({ timeout: 20000 });
});

test("external source changes hide cached benchmarks until matching catches up", async ({
  page,
}) => {
  const { default: Database } = await import("better-sqlite3");
  await page.goto("/");
  await expect(page.locator(".benchmark-badge").first()).toBeVisible();
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET price=3,calc_unit_price=.3,updated_at='2099-01-01 00:00:00' WHERE id=1",
  ).run();
  db.close();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".benchmark-badge")).toHaveCount(0);
  await page.getByText("Data ·", { exact: false }).click();
  await page
    .getByRole("button", { name: "Re-run matching", exact: true })
    .click();
  await expect(page.locator(".benchmark-badge").first()).toBeVisible({
    timeout: 20000,
  });
});

test("refresh routes reject unexpected inputs and cross-origin requests", async ({
  request,
}) => {
  const denied = await request.post("/api/datasets/matcher/refresh", {
    headers: { Origin: "https://evil.test" },
    data: { force: false },
  });
  expect(denied.status()).toBe(403);
  const invalid = await request.post("/api/datasets/matcher/refresh", {
    data: { path: "/tmp/untrusted" },
  });
  expect(invalid.status()).toBe(400);
  const missing = await request.get("/api/jobs/not-a-valid-id");
  expect(missing.status()).toBe(404);
});

test("searchable reference, province, trend and quantity preferences", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/item/2");
  const panel = page.locator(".reference-context");
  await expect(panel).toContainText("$2.00 per kg");
  await expect(panel).toContainText("$4.00 per kg");
  await expect(
    panel.getByRole("img", { name: /monthly average trend/ }),
  ).toBeVisible();
  await panel
    .getByLabel("Reference province", { exact: true })
    .selectOption("CA");
  await expect(panel).toContainText("$4.50 per kg");
  await expect(page).toHaveURL(/province=CA/);
  await panel
    .getByRole("button", { name: "Change reference", exact: true })
    .click();
  const search = panel.getByRole("combobox", {
    name: "Search reference products",
  });
  await search.fill("no such grocery");
  await expect(panel).toContainText("No reference products match");
  await search.fill("apple");
  await search.press("Enter");
  await expect(panel.getByRole("listbox")).toHaveCount(0);
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await panel.getByLabel("Package weight or count", { exact: true }).fill("2");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(panel).toContainText("$1.00 per kg");
  await panel
    .getByRole("button", { name: "Save price details", exact: true })
    .click();
  await page.reload();
  await expect(panel).toContainText("$1.00 per kg");
  await expect(
    panel.getByLabel("Reference province", { exact: true }),
  ).toHaveValue("CA");
  await expect(
    page.getByText("Choose or confirm a benchmark", { exact: true }),
  ).toHaveCount(0);
  await panel.screenshot({ path: "test-results/reference-mobile.png" });
  await panel
    .getByRole("button", { name: "Change reference", exact: true })
    .click();
  await panel
    .getByRole("button", {
      name: "No comparable reference for this item",
      exact: true,
    })
    .click();
  await expect(panel).toContainText("No comparable reference selected");
  await page.reload();
  await expect(panel).toContainText("No comparable reference selected");
});

for (const width of [390, 1280]) {
  test(`annual chart supports hover, touch, keyboard and weight units at ${width}px`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: "http://127.0.0.1:3101",
      viewport: { width, height: 900 },
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto("/item/2");
    const panel = page.locator(".reference-context");
    const historyYear = Number(
      await panel
        .getByLabel("Trend year", { exact: true })
        .locator("option")
        .last()
        .textContent(),
    );
    await panel
      .getByLabel("Trend year", { exact: true })
      .selectOption(String(historyYear));
    await expect(panel.locator(".trend-months button")).toHaveCount(12);
    await expect(panel.locator(".interactive-trend svg")).toContainText(
      "$4.62",
    );
    await panel
      .getByRole("button", { name: `January ${historyYear}`, exact: true })
      .click();
    await expect(panel.locator(".trend-readout")).toContainText("$3.10 per kg");
    const chart = panel.getByRole("group", {
      name: "Interactive monthly price chart",
      exact: true,
    });
    await chart.focus();
    await chart.press("ArrowRight");
    await expect(panel.locator(".trend-readout")).toContainText(
      `February ${historyYear}`,
    );
    await panel
      .getByRole("button", { name: `May ${historyYear}`, exact: true })
      .click();
    await expect(panel.locator(".trend-readout")).toContainText(
      "No published price",
    );
    await chart.focus();
    await chart.press("End");
    await expect(panel.locator(".trend-readout")).toContainText(
      `December ${historyYear}`,
    );
    await panel.getByRole("button", { name: "per lb", exact: true }).click();
    await expect(panel.locator(".price-context-card").first()).toContainText(
      "$0.91 per lb",
    );
    await expect(panel.locator(".trend-readout")).toContainText("per lb");
    await panel.getByRole("button", { name: "per kg", exact: true }).click();
    await expect(panel.locator(".price-context-card").first()).toContainText(
      "$2.00 per kg",
    );
    const svg = panel.locator(".interactive-trend svg");
    await svg.scrollIntoViewIfNeeded();
    const box = await svg.boundingBox();
    const january = await svg.evaluate((el) => {
      const lines = el.querySelectorAll(
        ".recharts-cartesian-grid-horizontal line",
      );
      const line = lines[0];
      const point = new DOMPoint(
        Number(line.getAttribute("x1")) + 2,
        100,
      ).matrixTransform((el as SVGSVGElement).getScreenCTM()!);
      return { x: point.x, y: point.y };
    });
    await page.mouse.move(january.x, january.y);
    await expect(panel.locator(".trend-readout")).toContainText(
      `January ${historyYear}`,
    );
    const december = await svg.evaluate((el) => {
      const lines = el.querySelectorAll(
        ".recharts-cartesian-grid-horizontal line",
      );
      const line = lines[0];
      const point = new DOMPoint(
        Number(line.getAttribute("x2")) - 2,
        100,
      ).matrixTransform((el as SVGSVGElement).getScreenCTM()!);
      return { x: point.x, y: point.y };
    });
    await svg.tap({
      position: { x: december.x - box!.x, y: december.y - box!.y },
    });
    await expect(panel.locator(".trend-readout")).toContainText(
      `December ${historyYear}`,
    );
    await panel.screenshot({
      path: `test-results/interactive-trend-${width}.png`,
    });
    await context.close();
  });
}

test("a $4.98 per pound flyer displays $10.98 per kg and converts back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const { default: Database } = await import("better-sqlite3");
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET price=4.98,post_price_text='lb',calc_unit_price=1.0979,calc_unit='per_100g',calc_basis='priced per 1 lb' WHERE id=3",
  ).run();
  db.close();
  await page.goto("/item/3");
  const panel = page.locator(".reference-context");
  await panel
    .getByRole("button", { name: "Find a reference", exact: true })
    .click();
  const search = panel.getByRole("combobox", {
    name: "Search reference products",
  });
  await search.fill("apple");
  await search.press("Enter");
  await expect(panel.locator(".price-context-card").first()).toContainText(
    "$10.98 per kg",
  );
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await panel
    .getByLabel("Package weight or count", { exact: true })
    .fill("4.98");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("lb");
  const flyer = panel.locator(".price-context-card").first();
  // Reproduce the reported result: entering the price as a weight cancels the price.
  await expect(flyer).toContainText("$2.20 per kg");
  await expect(flyer).toContainText("$4.98 for 4.98 lb");
  await panel
    .getByRole("button", { name: "Save price details", exact: true })
    .click();
  await page.reload();
  await expect(flyer).toContainText("$2.20 per kg");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await panel
    .getByRole("radio", { name: /Per lb, kg, or another unit/ })
    .check();
  await expect(
    panel.getByLabel("Package weight or count", { exact: true }),
  ).toHaveCount(0);
  await expect(flyer).toContainText("$10.98 per kg");
  await expect(flyer).toContainText("$4.98 for 1 lb");
  await panel.locator(".quantity-adjustment").screenshot({
    path: "test-results/flyer-price-details-mobile.png",
  });
  await panel
    .getByRole("button", { name: "Save price details", exact: true })
    .click();
  await page.reload();
  await expect(flyer).toContainText("$10.98 per kg");
  await panel.getByRole("button", { name: "per lb", exact: true }).click();
  await expect(panel.locator(".price-context-card").first()).toContainText(
    "$4.98 per lb",
  );
  await panel.getByRole("button", { name: "per kg", exact: true }).click();
  await expect(panel.locator(".price-context-card").first()).toContainText(
    "$10.98 per kg",
  );
});
