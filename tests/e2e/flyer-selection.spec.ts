import { test, expect } from "./fixtures";
import type { FlyerCatalog } from "../../lib/flyer-selection";

export const selectionCatalog: FlyerCatalog = {
  locations: ["K1A0B1"],
  flyers: [
    {
      id: "1",
      store: "market",
      merchant: "Market",
      name: "Weekly groceries",
      validFrom: "2020-01-01",
      validTo: "2099-01-01",
    },
    {
      id: "2",
      store: "market",
      merchant: "Market",
      name: "Special offers",
      validFrom: "2020-01-01",
      validTo: "2099-01-01",
    },
    {
      id: "3",
      store: "other",
      merchant: "Other Store",
      name: "Weekly groceries",
      validFrom: "2020-01-01",
      validTo: "2099-01-01",
    },
  ],
};

const status = {
  registry: [],
  datasets: { generation: "selection-fixture", statscan: null, matcher: null },
  flyers: null,
  refresh: {
    enabled: true,
    flyers: false,
    flyersPostal: true,
    mode: "local",
    reason: "",
  },
  jobs: [],
  lastCheck: null,
};

for (const width of [320, 1280]) {
  test(`review choices, remember per-area selections and inherit weekly stores at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const available = structuredClone(selectionCatalog);
    const requests: unknown[] = [];
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: status }),
    );
    await page.route("**/api/datasets/flyers/catalog?*", (route) =>
      route.fulfill({ json: available }),
    );
    await page.route("**/api/datasets/flyers/refresh", (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({
        status: 202,
        json: {
          id: "selection-job",
          dataset: "flyers",
          status: "done",
          message: "Flyers refreshed",
        },
      });
    });
    const visit = async (postal = "K1A0B1") => {
      available.locations = [postal];
      await page.goto(
        "/data?from=" +
          encodeURIComponent(
            `/?q=milk&merchant=BrowseOnly&postal=${postal}&province=ON`,
          ) +
          "#update",
      );
      await page
        .getByRole("button", { name: "Find stores & flyers", exact: true })
        .click();
    };
    await visit();
    await expect(
      page.getByRole("heading", { name: "Choose your stores" }),
    ).toBeFocused();
    const market = page.getByRole("checkbox", { name: /Market/ });
    await expect(market).not.toBeChecked();
    await market.focus();
    await page.keyboard.press("Space");
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await page
      .getByRole("checkbox", {
        name: "Market: Special offers (2)",
        exact: true,
      })
      .uncheck();
    await page.getByRole("button", { name: "Review 1 flyer" }).click();
    expect(requests).toEqual([]);
    await page.reload();
    await page.getByRole("button", { name: "Find stores & flyers" }).click();
    await expect(market).toBeChecked();
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await expect(
      page.getByRole("checkbox", {
        name: "Market: Special offers (2)",
        exact: true,
      }),
    ).not.toBeChecked();
    await page.getByRole("button", { name: "Review 1 flyer" }).click();
    await page
      .getByRole("button", { name: "Fetch selected flyers (1)" })
      .click();
    await expect
      .poll(() => requests)
      .toEqual([{ force: false, postal: "K1A0B1", flyerIds: ["1"] }]);
    available.flyers = available.flyers.map((f) => ({ ...f, id: f.id + "0" }));
    await visit();
    await expect(market).toBeChecked();
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await expect(
      page.getByRole("checkbox", {
        name: "Market: Special offers (20)",
        exact: true,
      }),
    ).toBeChecked();
    await page
      .getByRole("button", { name: "Deselect all", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Review 0 flyers" }),
    ).toBeDisabled();
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await visit("M5V2T6");
    await page.getByRole("checkbox", { name: /Other Store/ }).check();
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await visit();
    await expect(market).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: /Other Store/ }),
    ).not.toBeChecked();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/q=milk/);
    await expect(page).toHaveURL(/merchant=BrowseOnly/);
    await expect(page).toHaveURL(/postal=K1A0B1/);
    expect(requests).toHaveLength(1);
  });
}

test("discovery failure and empty catalog never launch product downloads", async ({
  page,
}) => {
  let failed = true;
  let downloads = 0;
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: status }),
  );
  await page.route("**/api/datasets/flyers/catalog?*", (route) =>
    failed
      ? route.fulfill({
          status: 503,
          json: {
            error:
              "Couldn’t load available flyers. No products were downloaded. Try again.",
          },
        })
      : route.fulfill({ json: { ...selectionCatalog, flyers: [] } }),
  );
  await page.route("**/api/datasets/flyers/refresh", (route) => {
    downloads++;
    return route.abort();
  });
  await page.goto("/data?from=" + encodeURIComponent("/?postal=K1A0B1"));
  await page
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  await expect(page.locator(".flyer-refresh").getByRole("alert")).toContainText(
    "No products were downloaded",
  );
  failed = false;
  await page
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  await expect(page.getByText(/No grocery flyers are available/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue to flyers" }),
  ).toBeDisabled();
  expect(downloads).toBe(0);
});

test("token can be corrected after discovery without losing flyer choices or saving credentials", async ({
  page,
}) => {
  await page.route("**/api/datasets", (route) =>
    route.fulfill({
      json: { ...status, refresh: { ...status.refresh, mode: "token" } },
    }),
  );
  await page.route("**/api/datasets/flyers/catalog?*", (route) =>
    route.fulfill({ json: selectionCatalog }),
  );
  const attempts: string[] = [];
  await page.route("**/api/datasets/flyers/refresh", (route) => {
    attempts.push(route.request().headers().authorization);
    expect(route.request().postDataJSON().flyerIds).toEqual(["1"]);
    return attempts.length === 1
      ? route.fulfill({
          status: 401,
          json: { error: "Refresh token was rejected." },
        })
      : route.fulfill({
          status: 202,
          json: {
            id: "token-job",
            dataset: "flyers",
            status: "done",
            message: "Flyers refreshed",
          },
        });
  });
  await page.goto("/data?from=" + encodeURIComponent("/?postal=K1A0B1"));
  await page
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  const token = page
    .locator(".flyer-refresh")
    .getByLabel("Refresh token", { exact: true });
  await token.fill("original-token");
  await page
    .getByRole("button", { name: "Check available flyers", exact: true })
    .click();
  await page.getByRole("checkbox", { name: /Market/ }).check();
  await page.getByRole("button", { name: "Continue to flyers" }).click();
  await page
    .getByRole("checkbox", { name: "Market: Special offers (2)" })
    .uncheck();
  await page.getByRole("button", { name: "Review 1 flyer" }).click();
  await page
    .getByRole("button", { name: "Fetch selected flyers (1)", exact: true })
    .click();
  await expect(token).toBeFocused();
  await expect(page.locator(".flyer-refresh").getByRole("alert")).toContainText(
    "Refresh token was rejected",
  );
  await token.fill("corrected-token");
  await page.getByRole("button", { name: "Start update", exact: true }).click();
  await expect
    .poll(() => attempts)
    .toEqual(["Bearer original-token", "Bearer corrected-token"]);
  await expect(token).toHaveCount(0);
  const data = await (await page.request.get("/api/user-data")).text();
  expect(data).not.toContain("original-token");
  expect(data).not.toContain("corrected-token");
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain("token");
});
