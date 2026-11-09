import { test, expect } from "@playwright/test";
import type { DatasetStatus, Job } from "../../lib/types";

const status: DatasetStatus = {
  registry: [],
  datasets: { generation: "ux-fixture", statscan: null, matcher: null },
  flyers: null,
  refresh: { enabled: true, flyers: true, mode: "local", reason: "" },
  jobs: [],
  lastCheck: null,
};

for (const width of [320, 390, 768, 1280]) {
  test(`navigation gives controls room at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: status }),
    );
    await page.goto("/");
    await expect(page.locator(".tile")).toHaveCount(48);
    const search = await page
      .getByRole("searchbox", { name: "Search products" })
      .boundingBox();
    const cart = await page
      .getByRole("link", { name: "Shopping cart", exact: true })
      .boundingBox();
    if (width < 900) {
      const filters = await page
        .getByRole("button", { name: "Filters", exact: true })
        .boundingBox();
      expect(filters!.y).toBeGreaterThan(search!.y);
      expect(search!.y).toBeGreaterThan(cart!.y);
      expect(filters!.height).toBeGreaterThanOrEqual(44);
    }
    if (width >= 900) expect(Math.abs(search!.y - cart!.y)).toBeLessThan(2);
    await expect(
      page.getByRole("link", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Refresh flyers", exact: true }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({ path: `test-results/simple-browse-${width}.png` });
  });
}

test("refresh asks for a transient token, preserves start errors, and recovers from status failure", async ({
  page,
}) => {
  let offline = false;
  let starts = 0;
  await page.route("**/api/datasets", (route) =>
    offline
      ? route.fulfill({ status: 503, json: { error: "Unavailable" } })
      : route.fulfill({
          json: { ...status, refresh: { ...status.refresh, mode: "token" } },
        }),
  );
  await page.route("**/api/datasets/flyers/refresh", (route) => {
    starts++;
    expect(route.request().headers().authorization).toBe(
      "Bearer fixture-token",
    );
    return route.fulfill({
      status: 401,
      json: { error: "Refresh token was rejected." },
    });
  });
  await page.goto("/?q=milk");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const hero = page.locator(".flyer-refresh");
  await expect(hero.getByLabel("Refresh token", { exact: true })).toHaveCount(
    0,
  );
  await hero
    .getByRole("button", { name: "Refresh flyers", exact: true })
    .click();
  const token = hero.getByLabel("Refresh token", { exact: true });
  await expect(token).toBeFocused();
  expect(starts).toBe(0);
  await token.fill("fixture-token");
  await hero.getByRole("button", { name: "Start refresh" }).click();
  await expect(hero.getByRole("alert")).toContainText(
    "Refresh token was rejected.",
  );
  await expect(token).toBeVisible();
  await token.fill("corrected-token");
  await expect(token).toHaveValue("corrected-token");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(hero.getByRole("alert")).toContainText(
    "Refresh token was rejected.",
  );
  await hero.getByRole("button", { name: "Check again" }).click();
  await expect(hero.getByRole("alert")).toHaveCount(0);
  offline = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(hero.getByRole("alert")).toContainText(
    "Couldn’t check update availability",
  );
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(hero.getByRole("alert")).toHaveCount(0);
  await page.getByRole("link", { name: "Browse", exact: true }).click();
  await expect(page).toHaveURL(/q=milk/);
  expect(starts).toBe(1);
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain("fixture-token");
});

test("another active dataset explains disabled refresh instead of showing an old success", async ({
  page,
}) => {
  const job: Job = {
    id: "other",
    dataset: "statscan",
    status: "running",
    stage: "fetching",
    message: "Updating reference prices",
    started_at: new Date().toISOString(),
  };
  await page.route("**/api/datasets", (route) =>
    route.fulfill({
      json: {
        ...status,
        jobs: [
          job,
          {
            ...job,
            id: "previous",
            dataset: "flyers",
            status: "done",
            message: "Old flyer success",
          },
        ],
      },
    }),
  );
  await page.goto("/settings");
  const hero = page.locator(".flyer-refresh");
  await expect(
    hero.getByRole("button", { name: "Refresh flyers", exact: true }),
  ).toBeDisabled();
  await expect(hero.getByRole("status")).toContainText(
    "Another data update is running",
  );
  await expect(hero).not.toContainText("Old flyer success");
});

for (const width of [320, 1280]) {
  test(`main navigation stays available across routes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?q=Apples&province=ON");
    await expect(page.locator(".tile")).toHaveCount(48);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    for (const url of ["/item/2", "/plan", "/settings", "/item/999999999"]) {
      await page.goto(url);
      await expect(nav).toHaveCount(1);
      await expect(
        nav.getByRole("link", { name: "Browse", exact: true }),
      ).toHaveAttribute("href", /q=Apples/);
      await expect(
        nav.getByRole("link", { name: /Shopping cart/ }),
      ).toBeVisible();
      await expect(
        nav.getByRole("link", { name: "Settings", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }
    await nav.getByRole("link", { name: "Browse", exact: true }).click();
    await expect(page).toHaveURL(/q=Apples/);
    await expect(page).toHaveURL(/province=ON/);
  });
}

test("cart explicitly identifies older and removed offers while preserving the saved item", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to cart", exact: true })
    .click();
  await page.route("**/api/cart?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.items = body.items.map((item: Record<string, unknown>) => ({
      ...item,
      valid_to: "2020-01-01T23:59:59Z",
      is_current: false,
    }));
    await route.fulfill({ response, json: body });
  });
  await page.getByRole("link", { name: /Shopping cart/ }).click();
  await expect(page.locator(".cart-offer-status")).toContainText(
    "Expired offer · saved from an older flyer",
  );
  await expect(page.locator(".cart-summary")).toContainText(
    "Includes 0 of 1 items",
  );
  await expect(page.locator(".cart-benchmark")).toHaveCount(0);
  await page.unroute("**/api/cart?*");
  await page.route("**/api/cart?*", (route) =>
    route.fulfill({ json: { items: [], generation: null, scopes: {} } }),
  );
  await page
    .getByRole("button", { name: "Refresh cart prices", exact: true })
    .click();
  await expect(page.locator(".cart-offer-status")).toContainText(
    "Offer no longer in the data",
  );
  await expect(page.locator(".cart-row")).toHaveCount(1);
  await page.unroute("**/api/cart?*");
  await page.route("**/api/cart?*", (route) => route.abort("failed"));
  await page
    .getByRole("button", { name: "Refresh cart prices", exact: true })
    .click();
  await expect(page.locator(".cart-offer-status")).toContainText("unverified");
  await expect(page.locator(".cart-row")).toHaveCount(1);
});

for (const width of [390, 1280]) {
  test(`navigation search works from every page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?province=ON&category=produce");
    await expect(page.locator(".tile")).toHaveCount(48);
    for (const url of ["/item/2", "/plan", "/settings"]) {
      await page.goto(url);
      const search = page.getByRole("searchbox", { name: "Search products" });
      await expect(search).toHaveCount(1);
      await page.locator("h1").first().click();
      await page.keyboard.press("/");
      await expect(search).toBeFocused();
      await search.fill("Apples");
      await expect(page).toHaveURL(
        new RegExp(url.replaceAll("/", "\\/") + "(?:\\?|$)"),
      );
      await search.press("Enter");
      await expect(page).toHaveURL(/q=Apples/);
      await expect(page).toHaveURL(/province=ON/);
      await expect(page).toHaveURL(/category=produce/);
      await expect(page.locator(".tile")).toHaveCount(48);
      await search.fill("no-such-product");
      await expect(page).toHaveURL(/q=no-such-product/);
      await expect(page.locator(".tile")).toHaveCount(0);
      await search.fill("");
      await expect(page).not.toHaveURL(/q=/);
      await expect(page.locator(".tile")).toHaveCount(48);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}
