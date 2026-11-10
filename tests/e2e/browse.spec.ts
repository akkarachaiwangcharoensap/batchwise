import { test, expect } from "@playwright/test";
import fs from "node:fs";
import type { Job } from "../../lib/types";

for (const width of [390, 1280]) {
  test(`flyer ingest activity and counters update live at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = "/tmp/flyer-web-e2e/state";
    const id = `11111111-1111-4111-8111-${width === 390 ? "111111111111" : "222222222222"}`;
    const active = `${state}/flyers.active.json`;
    const file = `${state}/jobs/${id}.json`;
    const old = fs.existsSync(active) ? fs.readFileSync(active, "utf8") : null;
    fs.mkdirSync(`${state}/jobs`, { recursive: true });
    const job: Job = {
      id,
      dataset: "flyers",
      status: "running",
      stage: "fetching",
      message: "Fetching Fixture Market flyer.",
      started_at: new Date().toISOString(),
      progress: {
        stage: "fetching",
        message: "Fetching Fixture Market flyer.",
        current_store: "Fixture Market",
        flyers_fetched: 0,
        items_written: 0,
        items_removed: 0,
        errors: 0,
        updated_at: new Date().toISOString(),
      },
      events: [],
    };
    const publish = () => {
      job.events!.push({
        at: new Date().toISOString(),
        stage: job.stage,
        message: job.message,
      });
      fs.writeFileSync(
        `${file}.tmp`,
        JSON.stringify({ ...job, pid: process.pid }),
      );
      fs.renameSync(`${file}.tmp`, file);
      fs.writeFileSync(active, JSON.stringify({ id }));
    };
    let starts = 0,
      loads = 0;
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/api/items") loads++;
    });
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.refresh = { enabled: true, flyers: true, mode: "local", reason: "" };
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/flyers/refresh", (route) => {
      starts++;
      expect(route.request().postDataJSON()).toEqual({ force: false });
      publish();
      return route.fulfill({ status: 202, json: job });
    });
    try {
      await page.goto("/");
      await expect(page.locator(".tile")).toHaveCount(48);
      await page.getByRole("link", { name: "Settings", exact: true }).click();
      const header = page.locator(".flyer-refresh");
      const initial = loads;
      await header
        .getByRole("button", { name: "Refresh flyers", exact: true })
        .click();
      await expect(
        header.getByRole("button", { name: "Refreshing flyers…", exact: true }),
      ).toBeDisabled();
      await expect(header.locator(".flyer-fetch-activity")).not.toHaveAttribute(
        "open",
        "",
      );
      await header.getByText("View refresh activity", { exact: true }).click();
      await expect(
        header.getByRole("log", { name: "Flyer ingestion activity" }),
      ).toContainText("Fetching Fixture Market");
      job.progress!.flyers_fetched = 1;
      job.progress!.items_written = 139;
      job.progress!.stage = "saved";
      job.stage = "saved";
      job.message = "Fetched Fixture Market flyer: 139 items processed.";
      publish();
      await expect(header.locator(".flyer-fetch-counts")).toContainText(
        "1 flyer fetched · 139 items saved",
        { timeout: 10000 },
      );
      await expect(header.getByRole("log")).toContainText(
        "139 items processed",
      );
      await header.screenshot({
        path: `test-results/live-flyer-ingest-${width}.png`,
      });
      job.status = "done";
      job.stage = "done";
      job.message = "Flyers refreshed";
      publish();
      await expect(
        header.getByRole("button", { name: "Refresh flyers", exact: true }),
      ).toBeEnabled({ timeout: 10000 });
      await page.getByRole("link", { name: "Browse", exact: true }).click();
      await expect.poll(() => loads).toBeGreaterThan(initial);
      expect(starts).toBe(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    } finally {
      if (old === null) fs.rmSync(active, { force: true });
      else fs.writeFileSync(active, old);
      fs.rmSync(file, { force: true });
    }
  });
}

test("flyers load when optional status is offline and Show more only fetches the next page", async ({
  page,
}) => {
  const requests: URLSearchParams[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/items")
      requests.push(new URL(req.url()).searchParams);
  });
  await page.route("**/api/datasets", (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.locator(".tile")).toHaveCount(48);
  await page.getByRole("button", { name: "Show 48 more", exact: true }).click();
  await expect(page.locator(".tile")).toHaveCount(96);
  expect(requests.filter((p) => p.get("offset") === "0")).toHaveLength(1);
  expect(requests.at(-1)?.get("offset")).toBe("48");
});

test("stored preview agrees with the price and one-unit package pricing survives reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/item/2");
  const panel = page.locator(".reference-context");
  const add = page.getByRole("button", {
    name: "Add Apples 1 kg to cart",
    exact: true,
  });
  const addBox = await add.boundingBox();
  expect(addBox!.width).toBeGreaterThan(100);
  expect(addBox!.height).toBeLessThan(60);
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await expect(
    panel.getByRole("radio", { name: /Use the flyer’s size or rate/ }),
  ).toBeChecked();
  const original = await panel
    .locator(".price-context-card--flyer strong")
    .innerText();
  await expect(panel.locator(".flyer-pricing-preview strong")).toHaveText(
    original,
  );
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  await panel.getByLabel("Package weight or count", { exact: true }).fill("1");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await expect(
    panel.getByRole("radio", { name: /For the whole package/ }),
  ).toBeChecked();
  await expect(
    panel.getByLabel("Package weight or count", { exact: true }),
  ).toHaveValue("1");
  await expect(panel.getByLabel("Package unit", { exact: true })).toHaveValue(
    "kg",
  );
  await expect(panel.locator(".flyer-pricing-preview strong")).toHaveText(
    await panel.locator(".price-context-card--flyer strong").innerText(),
  );
});

test("similar offers keep the selected location and reference province", async ({
  page,
}) => {
  await page.goto("/item/2?postal=K1N7K8&province=CA");
  await page.getByText(/^Other flyer prices/).click();
  const other = page.locator(".compare a").first();
  await expect(other).toHaveAttribute("href", /postal=K1N7K8.*province=CA/);
  await other.click();
  await expect(page).toHaveURL(/postal=K1N7K8.*province=CA/);
  await expect(
    page.getByLabel("Reference province", { exact: true }),
  ).toHaveValue("CA");
});

test("mobile browsing is compact and stores can be searched", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".tile")).toHaveCount(48);
  expect((await page.locator(".tile").first().boundingBox())!.y).toBeLessThan(
    400,
  );
  await expect(page.locator(".browse-reference")).not.toHaveAttribute(
    "open",
    "",
  );
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const stores = page.getByRole("searchbox", {
    name: "Find a store",
    exact: true,
  });
  await stores.fill("no such shop");
  await expect(
    page.getByText("No stores match. Try another name."),
  ).toBeVisible();
  await stores.fill("Fixture");
  await expect(
    page.getByRole("button", { name: /Fixture Store/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Filters", exact: true }),
  ).toBeFocused();
});

test("cart groups stores and identifies incomplete and unverified totals", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.goto("/item/7");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.route("**/api/cart?*", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.items[0].merchant = "Market A";
    body.items[1].merchant = "Market B";
    body.items[1].price = null;
    await route.fulfill({ response: res, json: body });
  });
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".cart-store-heading")).toHaveCount(2);
  await expect(page.locator(".cart-summary")).toContainText(
    "Includes 1 of 2 items",
  );
  await expect(page.locator(".cart-summary")).toContainText("$2.00");
  await expect(page.locator(".cart-store-heading").last()).toContainText(
    "Price check needed",
  );
  await page.unroute("**/api/cart?*");
  await page.route("**/api/cart?*", (route) => route.abort("failed"));
  await page
    .getByRole("button", { name: "Refresh cart prices", exact: true })
    .click();
  await expect(page.locator(".cart-summary")).toContainText("Unavailable");
  await expect(page.locator(".cart-benchmark")).toHaveCount(0);
});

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
    await page.getByText("Price comparisons", { exact: true }).click();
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
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByText("Data ·", { exact: false }).click();
  await page.getByText("Update data (administration)", { exact: true }).click();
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
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByText("Data ·", { exact: false }).click();
  await page.getByText("Update data (administration)", { exact: true }).click();
  const started = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/datasets/matcher/refresh") &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Re-run matching", exact: true })
    .click();
  const job = await (await started).json();
  // Wait for this job, not the previous run's success message.
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/jobs/${job.id}`);
        return (await response.json()).status;
      },
      { timeout: 20000 },
    )
    .toBe("done");
  await page.getByRole("link", { name: "Browse", exact: true }).click();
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
  await panel.getByText("View monthly price history", { exact: true }).click();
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
  await expect(
    panel.getByRole("radio", { name: /Use the flyer’s size or rate/ }),
  ).toBeChecked();
  await expect(panel.locator(".flyer-pricing-preview")).toContainText(
    "$2.00 per kg",
  );
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  await panel.getByLabel("Package weight or count", { exact: true }).fill("2");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(panel).toContainText("$1.00 per kg");
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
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
    await panel
      .getByText("View monthly price history", { exact: true })
      .click();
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
  await expect(
    panel.getByRole("radio", { name: /Use the flyer’s size or rate/ }),
  ).toBeChecked();
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  await panel
    .getByLabel("Package weight or count", { exact: true })
    .fill("4.98");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("lb");
  const flyer = panel.locator(".price-context-card").first();
  // Reproduce the reported result: entering the price as a weight cancels the price.
  await expect(flyer).toContainText("$2.20 per kg");
  await expect(flyer).toContainText("$4.98 for 4.98 lb");
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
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
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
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

for (const width of [390, 1280]) {
  test(`simple cart toggles, persists and shows benchmarks at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { default: Database } = await import("better-sqlite3");
    const db = new Database("/tmp/flyer-web-e2e/flyers.db");
    db.prepare(
      "UPDATE items SET image_url='https://example.test/apple.png' WHERE id=2",
    ).run();
    db.close();
    await page.route("https://example.test/apple.png", (r) =>
      r.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    await page.goto("/item/2");
    const add = page.getByRole("button", {
      name: "Add Apples 1 kg to cart",
      exact: true,
    });
    await expect(add).toHaveAttribute("aria-pressed", "false");
    await add.click();
    await expect(
      page.getByRole("button", {
        name: "Remove Apples 1 kg from cart",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("link", { name: "Shopping cart, 1 items", exact: true })
      .click();
    await expect(page.locator(".cart-row")).toHaveCount(1);
    await expect(page.locator(".cart-thumb img")).toBeVisible();
    await expect(page.locator(".cart-benchmark")).toContainText(
      "50.0% below average",
    );
    await expect(page.locator(".cart-benchmark")).toContainText("$4.00 per kg");
    await expect(page.locator(".cart-benchmark")).toContainText(
      "$2.00 per kg less",
    );
    await expect(page.locator(".cart-benchmark")).toContainText("Ontario");
    await page
      .getByRole("button", {
        name: "Increase quantity for Apples 1 kg",
        exact: true,
      })
      .click();
    await expect(page.locator(".cart-summary")).toContainText("$4.00");
    await page.reload();
    await expect(
      page.getByRole("spinbutton", {
        name: "Quantity for Apples 1 kg",
        exact: true,
      }),
    ).toHaveValue("2");
    await expect(page.locator(".cart-benchmark")).toContainText(
      "50.0% below average",
    );
    const quantity = page.getByRole("spinbutton", {
      name: "Quantity for Apples 1 kg",
      exact: true,
    });
    await quantity.fill("");
    await quantity.fill("2");
    await expect(page.locator(".cart-summary")).toContainText("$4.00");
    await page.getByRole("link", { name: "Apples 1 kg", exact: true }).click();
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.locator(".cart-row")).toHaveCount(1);
    await page.getByRole("link", { name: "Apples 1 kg", exact: true }).click();
    await page
      .getByRole("button", {
        name: "Remove Apples 1 kg from cart",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Add Apples 1 kg to cart",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "false");
    await page
      .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
      .click();
    await page.getByRole("link", { name: /Shopping cart/ }).click();
    await page
      .getByRole("button", {
        name: "Remove Apples 1 kg from cart",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your cart is empty", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator(".cart-row")).toHaveCount(1);
    await expect(page.locator(".cart-benchmark")).toContainText(
      "50.0% below average",
    );
    await expect(
      page.getByRole("button", { name: /Watch|Create list|Add need/ }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/cart-${width}.png`,
      fullPage: true,
    });
    await page.goto("/");
    const tile = page.locator(".tile").first();
    await tile
      .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
      .click();
    await expect(page).not.toHaveURL(/\/item\//);
    await expect(
      tile.getByRole("button", {
        name: "Remove Apples 1 kg from cart",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await tile
      .getByRole("button", {
        name: "Remove Apples 1 kg from cart",
        exact: true,
      })
      .click();
    await expect(
      tile.getByRole("button", {
        name: "Add Apples 1 kg to cart",
        exact: true,
      }),
    ).toHaveAttribute("aria-pressed", "false");
  });
}

test("cart reuses a current personal benchmark choice", async ({ page }) => {
  await page.goto("/item/2");
  const panel = page.locator(".reference-context");
  await expect(panel).toContainText("$2.00 per kg");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  await panel.getByLabel("Package weight or count", { exact: true }).fill("2");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(
    panel.getByText("Reference saved on this device.", { exact: true }),
  ).toBeVisible();
  await expect(panel).toContainText("Reference saved on this device.");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".cart-benchmark")).toContainText(
    "75.0% below average",
  );
  await expect(page.locator(".cart-benchmark")).toContainText("Your reference");
});

test("cart rejects invalid lookups", async ({ request }) => {
  expect((await request.get("/api/cart?ids=1,2,not-an-id")).status()).toBe(400);
  expect(
    (
      await request.get(
        "/api/cart?ids=" +
          Array.from({ length: 101 }, (_, i) => i + 1).join(","),
      )
    ).status(),
  ).toBe(400);
  expect((await request.get("/api/cart?ids=2&province=unknown")).status()).toBe(
    400,
  );
});

test("cart updates changed prices and hides stale benchmarks", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".cart-benchmark")).toContainText(
    "50.0% below average",
  );
  const { default: Database } = await import("better-sqlite3");
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET price=9,calc_unit_price=.9,updated_at=? WHERE id=2",
  ).run("2099-02-01 00:00:00");
  db.close();
  await page
    .getByRole("button", { name: "Refresh cart prices", exact: true })
    .click();
  await expect(page.locator(".cart-summary")).toContainText("$9.00");
  await expect(
    page.getByText("No comparable benchmark", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".cart-benchmark")).toHaveCount(0);
  await page.route("**/api/cart?**", (r) => r.abort());
  await page
    .getByRole("button", { name: "Refresh cart prices", exact: true })
    .click();
  await expect(page.locator(".cart-page").getByRole("alert")).toContainText(
    "Showing last available prices",
  );
  await expect(page.locator(".cart-row")).toHaveCount(1);
  await expect(page.locator(".cart-benchmark")).toHaveCount(0);
});

test("default per-pound pricing calculates and repairs empty saved quantities", async ({
  page,
}) => {
  const { default: Database } = await import("better-sqlite3");
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET name='Apples',price=4.98,post_price_text='lb',calc_unit_price=NULL,calc_unit=NULL,calc_basis=NULL WHERE id=6",
  ).run();
  db.close();
  await page.goto("/item/6");
  const panel = page.locator(".reference-context");
  await panel
    .getByRole("button", { name: "Find a reference", exact: true })
    .click();
  const search = panel.getByRole("combobox", {
    name: "Search reference products",
  });
  await search.fill("apple");
  await search.press("Enter");
  const flyer = panel.locator(".price-context-card--flyer");
  await expect(flyer).toContainText("$10.98 per kg");
  await expect(flyer).toContainText("Assuming $4.98 per lb");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await expect(
    panel.getByRole("radio", { name: /Per lb, kg, or another unit/ }),
  ).toBeChecked();
  await expect(panel.getByLabel("Priced per", { exact: true })).toHaveValue(
    "lb",
  );
  await expect(panel.locator(".flyer-pricing-preview")).toContainText(
    "$10.98 per kg",
  );
  const choiceKey = await page.evaluate(() =>
    Object.keys(localStorage).find((k) =>
      k.startsWith("flyer:benchmark-choice:v1:"),
    )!,
  );
  await expect
    .poll(() =>
      page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!).quantity,
        choiceKey,
      ),
    )
    .toBe("1");
  // Reproduce an earlier saved reference whose selected rate had no denominator.
  await page.evaluate((key) => {
    const choice = JSON.parse(localStorage.getItem(key)!);
    choice.quantity = "";
    choice.benchmark.flyer_price = null;
    choice.benchmark.percent_difference = null;
    choice.benchmark.difference = null;
    localStorage.setItem(key, JSON.stringify(choice));
  }, choiceKey);
  await page.reload();
  await expect(flyer).toContainText("$10.98 per kg");
  await expect
    .poll(() =>
      page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!).quantity,
        choiceKey,
      ),
    )
    .toBe("1");
  await panel.getByRole("button", { name: "per lb", exact: true }).click();
  await expect(flyer).toContainText("$4.98 per lb");
  await page.reload();
  await expect(flyer).toContainText("$10.98 per kg");
  await page
    .getByRole("button", { name: "Add Apples to cart", exact: true })
    .click();
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".cart-benchmark")).toContainText("$10.98 per kg");
});

test("cart quantities use explicit rate units without reinterpreting stored offer counts", async ({
  page,
}) => {
  const { default: Database } = await import("better-sqlite3");
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET price=2,post_price_text='100 g',calc_unit_price=2,calc_unit='per_100g',calc_basis='priced per 100 g' WHERE id=8",
  ).run();
  db.close();
  await page.goto("/item/8");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".quantity-basis")).toHaveText("g");
  const quantity = page.getByRole("spinbutton", {
    name: "Quantity for Apples 1 kg",
    exact: true,
  });
  await expect(quantity).toHaveValue("100");
  await quantity.fill("250");
  await expect(page.locator(".cart-summary")).toContainText("$5.00");
  await page.reload();
  await expect(quantity).toHaveValue("250");
  await expect(page.locator(".cart-summary")).toContainText("$5.00");
});

test("price details autosave the final edit and retain saved values for invalid input", async ({
  page,
}) => {
  await page.goto("/item/2");
  const panel = page.locator(".reference-context");
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await expect(
    panel.getByRole("button", { name: "Save price details", exact: true }),
  ).toHaveCount(0);
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  const quantity = panel.getByLabel("Package weight or count", { exact: true });
  await quantity.fill("2");
  await quantity.fill("3");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(panel).toContainText("Reference saved on this device.");
  await quantity.fill("");
  await expect(panel).toContainText("Not saved: enter a positive quantity");
  await page.reload();
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await panel.getByText("Edit flyer price details", { exact: true }).click();
  await expect(quantity).toHaveValue("3");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage unavailable");
    };
  });
  await quantity.fill("4");
  await expect(panel).toContainText(
    "could not be saved because browser storage is unavailable",
  );
});
