import fs from "node:fs/promises";
import path from "node:path";
import { URL, URLSearchParams } from "node:url";
import { chromium, expect as baseExpect } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 30_000 });

// Run against a local production preview with a dedicated USER_DB. The script
// saves sample watchlist entries under a new browser profile; it never fetches
// new flyer/source data or runs analysis.
const baseURL = process.argv[2] || "http://127.0.0.1:3109";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname))
  throw new Error("Use a local preview with isolated personal-data storage.");
const destination = path.resolve(process.argv[3] || "docs/screenshots");
await fs.mkdir(destination, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL,
  viewport: { width: 1440, height: 1800 },
  deviceScaleFactor: 1,
  locale: "en-CA",
  timezoneId: "America/Toronto",
  reducedMotion: "reduce",
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const visit = (pathname) =>
  page.goto(pathname, { waitUntil: "domcontentloaded" });
const errors = [];
const captures = [];
page.on("pageerror", (error) => errors.push(error.message));

async function readApi(endpoint) {
  const response = await context.request.get(endpoint);
  if (!response.ok())
    throw new Error(`Cannot read ${endpoint}: HTTP ${response.status()}`);
  return response.json();
}

async function settleImages() {
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.waitForFunction(() =>
    Array.from(globalThis.document.images).every((img) => {
      const box = img.getBoundingClientRect();
      return (
        !img.checkVisibility() ||
        box.width === 0 ||
        box.height === 0 ||
        box.bottom <= 0 ||
        box.top >= globalThis.innerHeight ||
        box.right <= 0 ||
        box.left >= globalThis.innerWidth ||
        img.complete
      );
    }),
  );
}
async function capture(name, fullPage = false) {
  if (fullPage) {
    for (const row of await page.locator(".watch-row").all()) {
      await row.scrollIntoViewIfNeeded();
      await settleImages();
    }
    await page.evaluate(() =>
      globalThis.scrollTo({ top: 0, behavior: "instant" }),
    );
  }
  await settleImages();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: path.join(destination, name),
    animations: "disabled",
    fullPage,
  });
  captures.push({
    file: name,
    route: page.url().replace(new URL(baseURL).origin, ""),
    viewport: page.viewportSize(),
    full_page: fullPage,
  });
}

try {
  // Require a numeric comparison, rather than an identity-only match. Prefer a
  // high-confidence offer; retained weeks keep captures useful as flyers expire.
  const filters = new URLSearchParams({
    category: "produce",
    group: "week",
    benchmark: "1",
    comparison: "below_benchmark,near_benchmark,above_benchmark",
    province: "ON",
    limit: "24",
  });
  let data = await readApi(`/api/items?${filters}`);
  let period = "current";
  let week = null;
  if (!data.items?.length) {
    period = "past";
    filters.set("period", period);
    data = await readApi(`/api/items?${filters}`);
    week = data.meta?.pastWeeks?.[0]?.start;
    if (week) {
      filters.set("week", week);
      data = await readApi(`/api/items?${filters}`);
    }
  }
  if (!data.items?.length)
    throw new Error("Load flyer data with comparable produce offers first.");
  const example = data.items[0];
  const browseParams = new URLSearchParams({
    period,
    category: "produce",
    benchmark: "1",
    province: "ON",
  });
  if (week) browseParams.set("week", week);
  const browse = `/?${browseParams}`;
  await visit(browse);
  await expect(page.locator("article.tile").first()).toBeVisible();
  await capture("browse-desktop.png");

  const flyerSearch = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  const flyerQuery = example.benchmark.product_name;
  await flyerSearch.fill(flyerQuery);
  await expect(
    page.getByRole("listbox").getByRole("option").first(),
  ).toBeVisible();
  await capture("browse-search.png");
  await flyerSearch.press("Escape");

  await visit(`/item/${example.item_id}?province=ON`);
  await expect(page.locator("main.detail h1")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How this price compares", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('section[aria-labelledby="reference-heading"]'),
  ).toHaveAttribute("aria-busy", "false");
  await page.setViewportSize({ width: 1440, height: 1100 });
  const reference = page.locator("#reference-heading");
  await reference.evaluate((node) =>
    globalThis.scrollTo({
      top: globalThis.scrollY + node.getBoundingClientRect().top - 100,
      behavior: "instant",
    }),
  );
  await capture("price-comparison.png");

  // Use ordinary UI actions so the watchlist screenshot reflects real saving.
  const examples = [
    example,
    ...data.items.filter((item) => item.item_id !== example.item_id),
  ].slice(0, 2);
  for (const item of examples) {
    await visit(`/item/${item.item_id}`);
    const add = page
      .getByRole("button", { name: /^Add .* to watchlist$/ })
      .first();
    await expect(add).toBeEnabled();
    await add.click();
    await expect(
      page.getByRole("button", { name: /^Remove .* from watchlist$/ }).first(),
    ).toBeVisible();
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
  }
  await visit("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(examples.length);
  await page
    .getByRole("combobox", { name: "Add a grocery", exact: true })
    .fill("Oats");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.locator(".watch-row")).toHaveCount(examples.length + 1);
  await expect(
    page.getByRole("button", { name: "Check prices", exact: true }),
  ).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator(".watch-status").first()).not.toBeEmpty();
  await capture("watchlist-desktop.png", true);

  await visit("/data#update");
  await expect(
    page.getByRole("heading", { name: "Where do you shop?", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Postal code", exact: true })
    .fill("K1N7K8");
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeEnabled();
  await capture("fetch-flyers.png");

  await page.setViewportSize({ width: 390, height: 1100 });
  await visit("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(examples.length + 1);
  await expect(
    page.getByRole("button", { name: "Check prices", exact: true }),
  ).toBeEnabled({ timeout: 60_000 });
  await capture("watchlist-mobile.png", true);

  // The source catalogue, history and shopping references work without flyers.
  const catalog = await readApi(
    "/api/statscan/products?category=produce&limit=100",
  );
  const product =
    catalog.products.find((item) => /apples/i.test(item.original_label)) ??
    catalog.products[0];
  const geography =
    catalog.geographies.find((area) => area.province_code === "ON") ??
    catalog.geographies.find((area) => area.kind === "country");
  if (!product || !geography)
    throw new Error("Load Statistics Canada products and regions first.");
  const trendsParams = new URLSearchParams({
    category: "produce",
    geography: geography.geography_id,
    product: product.product_id,
  });
  const trends = `/trends?${trendsParams}`;
  await page.setViewportSize({ width: 1440, height: 1350 });
  await visit(trends);
  await expect(
    page.getByRole("heading", { name: product.original_label, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await capture("trends-desktop.png");

  const sourceSearch = page.getByRole("combobox", {
    name: "Search Statistics Canada products",
    exact: true,
  });
  const sourceQuery = product.display_name;
  await sourceSearch.fill(sourceQuery);
  await expect(
    page.getByRole("listbox").getByRole("option").first(),
  ).toBeVisible();
  await capture("trends-search.png");
  await sourceSearch.press("Escape");

  const selectedProducts = [
    product,
    ...catalog.products.filter(
      (item) => item.product_id !== product.product_id,
    ),
  ].slice(0, 3);
  for (const item of selectedProducts) {
    await page
      .getByRole("checkbox", {
        name: `Add ${item.original_label} to shopping references`,
        exact: true,
      })
      .check();
  }
  await page.getByRole("link", { name: /^Review list/ }).click();
  const shopping = page.getByRole("region", {
    name: "Your shopping references",
    exact: true,
  });
  await expect(shopping.locator(".statscan-row-price strong")).toHaveCount(
    selectedProducts.length,
  );
  await shopping.getByText("Preview list", { exact: true }).click();
  await expect(
    shopping.getByRole("textbox", { name: "Shopping reference list text" }),
  ).toContainText("Statistics Canada");
  await expect(
    shopping.getByRole("link", { name: "Email list", exact: true }),
  ).toHaveAttribute("href", /^mailto:/);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await shopping.evaluate((node) =>
    globalThis.scrollTo({
      top: globalThis.scrollY + node.getBoundingClientRect().top - 100,
      behavior: "instant",
    }),
  );
  await capture("shopping-references.png");

  if (errors.length) throw new Error(errors.join("\n"));
  await fs.writeFile(
    path.join(destination, "capture.json"),
    JSON.stringify(
      {
        captured_at: new Date().toISOString(),
        timezone: "America/Toronto",
        source:
          "Existing local flyer and monthly-average data; no source downloads during capture.",
        browse,
        flyer_period: period,
        flyer_week: week ?? data.meta?.currentWeek,
        comparison_item: {
          id: example.item_id,
          name: example.name,
          offer_status: example.offer_status,
          valid_from: example.valid_from,
          valid_to: example.valid_to,
          confidence: example.benchmark.confidence,
          reference_month: example.benchmark.reference_month,
        },
        statscan: {
          product: { id: product.product_id, label: product.original_label },
          geography: {
            id: geography.geography_id,
            label: geography.original_label,
          },
          source: catalog.source,
          selected_products: selectedProducts.map((item) => ({
            id: item.product_id,
            label: item.original_label,
          })),
        },
        search_queries: { flyers: flyerQuery, statscan: sourceQuery },
        personal_data:
          "Sample watchlist and shopping references saved to a new browser profile in isolated USER_DB.",
        files: captures.map(({ file }) => file),
        captures,
      },
      null,
      2,
    ) + "\n",
  );
  process.stdout.write(
    `Saved ${captures.length} app screenshots to ${destination}\n`,
  );
} finally {
  await browser.close();
}
