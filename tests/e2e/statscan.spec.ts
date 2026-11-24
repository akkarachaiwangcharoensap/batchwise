import { test, expect, navigateViaHeader } from "./fixtures";

for (const width of [320, 390, 768, 1280]) {
  test(`StatCan search, geography, monthly values and shareable years at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const catalog = await (await request.get("/api/statscan/products")).json();
    const id = catalog.products[0].product_id;
    await page.goto("/trends");
    await expect(
      page.getByRole("heading", { name: "Price trends", exact: true }),
    ).toBeVisible();
    const field = page.getByRole("searchbox", {
      name: "Search Statistics Canada products",
    });
    await field.fill("Apples");
    await expect(page).toHaveURL(/\/trends$/);
    await page
      .getByRole("search", { name: "Search Statistics Canada", exact: true })
      .getByRole("button", { name: "Search", exact: true })
      .click();
    await expect(page).toHaveURL(/q=Apples/);
    await page.locator(".trends-products a").first().click();
    await expect(page).toHaveURL(new RegExp(`product=${id}`));
    await expect(page.locator(".trends-latest strong")).toContainText(
      "$4.50 per kg",
    );
    await expect(
      page.getByRole("img", {
        name: /Statistics Canada monthly average trend/,
      }),
    ).not.toHaveAttribute("aria-label", /flyer/);
    await expect(
      page.getByText("This flyer’s price", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("combobox", { name: "Price geography" })
      .selectOption("6");
    await expect(page.locator(".trends-latest strong")).toHaveText(
      "$4.00 per kg",
    );
    const selector = page.getByRole("combobox", { name: "Trend year" });
    await expect(selector).toBeVisible();
    const oldestYear = await selector
      .locator("option")
      .last()
      .getAttribute("value");
    // Options without an explicit value use their text as the HTML value.
    const historicalYear =
      oldestYear || (await selector.locator("option").last().innerText());
    await selector.selectOption(historicalYear);
    await expect(page).toHaveURL(new RegExp(`year=${historicalYear}`));
    const chart = page.getByRole("group", {
      name: "Interactive monthly price chart",
      exact: true,
    });
    await chart.focus();
    await chart.press("Home");
    await expect(page.locator(".trend-readout")).toContainText(
      `January ${historicalYear}`,
    );
    await chart.press("ArrowRight");
    await expect(page.locator(".trend-readout")).toContainText(
      `February ${historicalYear}`,
    );
    await page
      .getByRole("button", { name: `May ${historicalYear}`, exact: true })
      .click();
    await expect(page.locator(".trend-readout")).toContainText(
      "No published price",
    );
    const summary = page.locator(".reference-trend summary");
    await summary.focus();
    await summary.press("Enter");
    await expect(page.locator(".reference-trend details")).toHaveAttribute(
      "open",
      "",
    );
    await expect(summary.locator(".disclosure-hide")).toBeVisible();
    await expect(page.locator(".reference-trend table")).toBeVisible();
    await page.getByRole("button", { name: "per lb", exact: true }).click();
    await expect(page.locator(".trends-latest strong")).toContainText(
      "$1.81 per lb",
    );
    const shared = page.url();
    await page.reload();
    await expect(selector).toHaveValue(historicalYear!);
    await expect(
      page.getByRole("combobox", { name: "Price geography" }),
    ).toHaveValue("6");
    await expect(field).toHaveValue("Apples");
    await page.getByRole("link", { name: "Clear search", exact: true }).click();
    await expect(page).not.toHaveURL(/q=Apples/);
    await expect(page).toHaveURL(/product=/);
    await page.goBack();
    await expect(page).toHaveURL(shared);
    await expect(field).toHaveValue("Apples");
    await expect(page.locator(".trends-latest strong")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/statscan-${width}.png`,
      fullPage: true,
    });
  });
}

test("empty search, unavailable sources and unknown members have recovery actions", async ({
  page,
}) => {
  await page.goto("/trends?q=not-a-real-product");
  await expect(page.getByText(/No products match this search/)).toBeVisible();
  await page.getByRole("link", { name: "Clear search", exact: true }).click();
  await expect(page.locator(".trends-products a")).toHaveCount(1);
  await page.goto("/trends?product=999&geography=6");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "product not found",
  );
  let failed = true;
  await page.route("**/api/statscan/products?*", (route) =>
    failed
      ? route.fulfill({
          status: 503,
          json: { error: "Statistics Canada data is unavailable." },
        })
      : route.continue(),
  );
  await page.goto("/trends");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "unavailable",
  );
  await expect(
    page
      .getByRole("main")
      .getByRole("link", { name: "Flyers & analysis", exact: true }),
  ).toBeVisible();
  failed = false;
  await page.getByRole("button", { name: "Retry product search" }).click();
  await expect(page.locator(".trends-products a")).toHaveCount(1);
});

test("catalog paging keeps selection and city series retain withheld source observations", async ({
  page,
  request,
}) => {
  const catalog = await (await request.get("/api/statscan/products")).json();
  const series = await (
    await request.get("/api/statscan/products/21?geography=6")
  ).json();
  const city = {
    geography_id: "12",
    original_label: "Whitehorse, Yukon",
    kind: "city",
    province_code: "YT",
  };
  await page.route("**/api/statscan/products?*", (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset") || 0,
    );
    return route.fulfill({
      json: {
        ...catalog,
        total: 30,
        offset,
        products: Array.from({ length: offset === 0 ? 25 : 5 }, (_, index) => ({
          ...catalog.products[0],
          product_id: String(index + offset + 1),
          original_label: `Example product ${index + offset + 1}, per kilogram`,
        })),
        geographies: [...catalog.geographies, city],
      },
    });
  });
  const month = series.source.latestMonth;
  const row = {
    ...series.history.at(-1),
    month,
    value: 7,
    canonical_price: null,
    status: "x",
    symbol: "",
    terminated: "",
    comparable: 0,
    reason: "Withheld source price",
  };
  await page.route("**/api/statscan/products/21?geography=12", (route) =>
    route.fulfill({
      json: { ...series, geography: city, latest: null, history: [row] },
    }),
  );
  await page.goto("/trends?product=21&geography=12");
  await expect(page.locator(".trends-products a")).toHaveCount(25);
  await page
    .getByRole("navigation", { name: "Product result pages" })
    .getByRole("link", { name: "Next", exact: true })
    .click();
  await expect(page.locator(".trends-products a")).toHaveCount(5);
  await expect(page).toHaveURL(/product=21/);
  await expect(page.locator(".trends-series-heading")).toContainText(
    "Whitehorse, Yukon · City series",
  );
  await expect(page.locator(".trends-latest strong")).toHaveText(
    "No usable price",
  );
  await expect(page.locator(".trend-readout")).toContainText(
    "Withheld source price",
  );
  await page.locator(".reference-trend summary").click();
  await expect(page.locator(".reference-trend table")).toContainText("$7.00");
  await expect(page.locator(".reference-trend table")).toContainText(
    "Withheld source price",
  );
  await expect(page.locator(".recharts-line .recharts-line-curve")).toHaveCount(
    0,
  );
});

test("source generation mismatch and superseded geography requests cannot show stale values", async ({
  page,
}) => {
  let mismatch = true;
  await page.route("**/api/statscan/products/21?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (mismatch) body.source.generation = "new-generation";
    await route.fulfill({ response, json: body });
  });
  await page.goto("/trends?product=21&geography=11");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "source changed",
  );
  await expect(page.locator(".trends-latest")).toHaveCount(0);
  mismatch = false;
  await page.getByRole("button", { name: "Retry price history" }).click();
  await expect(page.locator(".trends-latest strong")).toHaveText(
    "$4.50 per kg",
  );
  await page.unroute("**/api/statscan/products/21?*");
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/statscan/products/21?geography=6", async (route) => {
    const response = await route.fetch();
    await held;
    try {
      await route.fulfill({ response });
    } catch {
      /* Request was canceled. */
    }
  });
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("6");
  await expect(page.locator(".trends-latest")).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("11");
  release!();
  await expect(page.locator(".trends-latest strong")).toHaveText(
    "$4.50 per kg",
  );
  await expect(page.locator(".trends-series-heading")).toContainText("Canada");
});

test("trends navigation retains flyer filters and shared disclosure semantics", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/?q=Apples&category=produce");
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.locator(".browse-reference > summary").click();
  await page
    .getByRole("combobox", { name: "Reference province" })
    .selectOption("ON");
  await expect(page).toHaveURL(/province=ON/);
  await expect(page.locator(".tile").first()).toBeVisible();
  await navigateViaHeader(page, "Price trends");
  await expect(page.locator(".nav-menu__mobile")).toHaveText("Menu");
  await expect(page.locator(".nav-menu > summary")).toHaveAttribute(
    "data-mobile-active",
    "true",
  );
  await page.locator(".nav-menu > summary").click();
  await expect(
    page.getByRole("link", { name: "Price trends", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");
  await page.locator(".trends-products a").first().click();
  await expect(
    page.getByRole("combobox", { name: "Price geography" }),
  ).toHaveValue("6");
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(/q=Apples/);
  await expect(page).toHaveURL(/province=ON/);
  await expect(page).toHaveURL(/category=produce/);
  const summary = page.locator(".browse-reference > summary");
  await expect(summary.locator(".disclosure-show")).toBeVisible();
  await summary.click();
  await expect(summary.locator(".disclosure-hide")).toBeVisible();
  const bounds = await summary.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  await expect(summary.getByRole("button")).toHaveCount(0);
});
