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
      expect(Math.abs(filters!.y - search!.y)).toBeLessThan(2);
      expect(search!.y).toBeGreaterThan(cart!.y);
      expect(filters!.height).toBeGreaterThanOrEqual(44);
    } else {
      expect(
        Math.abs(search!.y + search!.height / 2 - cart!.y - cart!.height / 2),
      ).toBeLessThan(2);
    }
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
  await page.getByRole("link", { name: "← Browse", exact: true }).click();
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
