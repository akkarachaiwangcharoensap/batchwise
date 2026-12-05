import { editSavedPlan } from "./personal-data";
import { mockFlyerCatalog } from "./flyer-catalog";
import { test, expect, navigateViaHeader } from "./fixtures";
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
      .getByRole("combobox", { name: "Search products" })
      .boundingBox();
    const cart = await page
      .getByRole("link", { name: "Deal watchlist", exact: true })
      .boundingBox();
    if (width < 900) {
      const filters = await page
        .getByRole("button", { name: "Filters", exact: true })
        .boundingBox();
      expect(filters!.y).toBeGreaterThan(cart!.y);
      expect(cart!.y).toBeGreaterThan(search!.y);
      expect(filters!.height).toBeGreaterThanOrEqual(44);
    }
    if (width >= 900) {
      const browse = await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Browse", exact: true })
        .boundingBox();
      expect(search!.x + search!.width).toBeLessThan(browse!.x);
      expect(Math.abs(search!.y - cart!.y)).toBeLessThan(2);
    }
    await page.locator(".nav-menu > summary").click();
    await expect(
      page.getByRole("link", { name: "Settings", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".nav-menu > summary")).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Find stores & flyers", exact: true }),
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
  await page.route("**/api/datasets/flyers/catalog?*", (route) => {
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
  await navigateViaHeader(page, "Flyers & analysis");
  const hero = page.locator(".flyer-refresh");
  await expect(hero.getByLabel("Refresh token", { exact: true })).toHaveCount(
    0,
  );
  await hero
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  const token = hero.getByLabel("Refresh token", { exact: true });
  await expect(token).toBeFocused();
  expect(starts).toBe(0);
  await token.fill("fixture-token");
  await hero
    .getByRole("button", { name: "Check available flyers", exact: true })
    .click();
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
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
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
  await page.goto("/data");
  const hero = page.locator(".flyer-refresh");
  await expect(
    hero.getByRole("button", { name: "Find stores & flyers", exact: true }),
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
        nav.getByRole("link", { name: /Deal watchlist/ }),
      ).toBeVisible();
      await nav.locator(".nav-menu > summary").click();
      await expect(
        nav.getByRole("link", { name: "Settings", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }
    await nav
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/q=Apples/);
    await expect(page).toHaveURL(/province=ON/);
  });
}

test("watchlist preserves expired and missing offers and reports failed verification", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await editSavedPlan(page, (p) => {
    p.lists[0].entries[0].deal!.valid_to = "2020-01-01T23:59:59Z";
  });
  await page.route("**/api/planner", (route) =>
    route.fulfill({ json: { results: {}, saved: [], stores: [] } }),
  );
  await page.getByRole("link", { name: /Deal watchlist/ }).click();
  await expect(page.locator(".watch-status")).toContainText("Expired deal");
  await expect(page.locator(".watch-row")).toHaveCount(1);
  await page.unroute("**/api/planner");
  await page.route("**/api/planner", (route) => route.abort());
  await page.getByRole("button", { name: "Check prices", exact: true }).click();
  await expect(page.locator(".watch-status")).toContainText("unverified");
  await expect(page.locator(".watch-row")).toHaveCount(1);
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
      const search = page.getByRole("combobox", { name: "Search products" });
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
      await expect(page).toHaveURL(/q=Apples/);
      await search.press("Enter");
      await expect(page).toHaveURL(/q=no-such-product/);
      await expect(page.locator(".tile")).toHaveCount(0);
      await search.fill("");
      await search.press("Enter");
      await expect(page).not.toHaveURL(/q=/);
      await expect(page.locator(".tile")).toHaveCount(48);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

test("postal refresh needs no server default and reports completion honestly", async ({
  page,
}) => {
  await mockFlyerCatalog(page);
  const current: DatasetStatus = {
    ...status,
    refresh: { ...status.refresh, flyers: false, flyersPostal: true },
    jobs: [],
  };
  let starts = 0;
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/datasets/flyers/refresh", (route) => {
    starts++;
    expect(route.request().postDataJSON().postal).toBe("K1A0B1");
    current.jobs = [
      {
        id: "postal-job",
        dataset: "flyers",
        status: "running",
        stage: "fetching",
        message: "Downloading nearby flyers",
        started_at: new Date().toISOString(),
      },
    ];
    return route.fulfill({ status: 202, json: current.jobs[0] });
  });
  await page.goto(
    "/settings?from=" + encodeURIComponent("/?q=milk&province=ON"),
  );
  await expect(
    page.getByRole("heading", { name: "Location", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: /Browse this location/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Flyer postal code").fill("invalid");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "valid Canadian postal code",
  );
  expect(starts).toBe(0);
  await page.getByLabel("Flyer postal code").fill("k1a 0b1");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(
    page.getByText(
      "Location updated: K1A0B1. New flyers have not been downloaded.",
    ),
  ).toBeVisible();
  expect(starts).toBe(0);
  await page
    .getByRole("link", { name: "Update flyers for this location" })
    .click();
  await expect(page.getByLabel("Postal code", { exact: true })).toHaveValue(
    "K1A0B1",
  );
  await page
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await page.getByRole("button", { name: "Continue to flyers" }).click();
  await page.getByRole("button", { name: "Review 1 flyer" }).click();
  await page
    .getByRole("button", { name: "Fetch selected flyers (1)", exact: true })
    .click();
  await expect(page.locator(".update-badge")).toHaveText("Updating flyers");
  await expect(page.getByText("Update applied", { exact: true })).toHaveCount(
    0,
  );
  current.jobs[0] = {
    ...current.jobs[0],
    status: "done",
    message: "Flyers refreshed",
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".update-badge")).toHaveText("Update applied");
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeEnabled();
  expect(starts).toBe(1);
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(/postal=K1A0B1/);
  await expect(page).toHaveURL(/q=milk/);
  await expect(page).toHaveURL(/province=ON/);
});

test("disabled server explains why postal input cannot enable downloads", async ({
  page,
}) => {
  await page.route("**/api/datasets", (route) =>
    route.fulfill({
      json: {
        ...status,
        refresh: {
          ...status.refresh,
          enabled: false,
          reason: "Start the local launcher to enable updates.",
        },
      },
    }),
  );
  await page.goto("/settings");
  await page.getByLabel("Flyer postal code").fill("K1A 0B1");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Update flyers for this location" })
    .click();
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("status").filter({ hasText: "Start the local launcher" }),
  ).toBeVisible();
});
