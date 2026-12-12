import { test, expect, navigateViaHeader } from "./fixtures";
import { ANALYSIS_CATEGORIES } from "../../lib/analysis-eligibility";

for (const width of [320, 1280]) {
  test(`workflow and personal-data navigation retain Browse context at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?q=Apples&category=produce&sort=price&province=ON");
    await expect(page.locator(".tile")).toHaveCount(48);
    const browseUrl = page.url();
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const destinations = nav.locator(
      ".site-nav__links > a, .watchlist-preview > .planner-link",
    );
    await expect(destinations.nth(0)).toHaveAccessibleName("Browse");
    await expect(destinations.nth(1)).toHaveAccessibleName("Flyers & analysis");
    await expect(destinations.nth(2)).toHaveAccessibleName("Deal watchlist");
    const flyers = nav.getByRole("link", { name: "Flyers & analysis" });
    await expect(flyers).toBeVisible();
    await flyers.click();
    await expect(flyers).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Flyers & analysis",
    );
    await expect(page.locator(".flyer-refresh")).toHaveCount(1);
    await expect(
      page.getByRole("navigation", { name: "Flyer workflow" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Open offer analysis" }).click();
    await expect(page).toHaveURL(/tab=analysis/);
    await expect(
      page.getByRole("region", { name: "Analyze weekly flyer offers" }),
    ).toContainText("Uses offers already downloaded");
    await page
      .getByText("Supported categories & excluded offers", { exact: true })
      .click();
    const included = page.getByRole("list", {
      name: "Categories included in weekly analysis",
    });
    await expect(included.locator("li")).toHaveCount(
      ANALYSIS_CATEGORIES.length,
    );
    for (const category of ANALYSIS_CATEGORIES)
      await expect(
        included.locator(
          `img[src="/illustrations/categories/${category}.svg"]`,
        ),
      ).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/flyer-workflow-${width}.png`,
      fullPage: true,
    });
    await navigateViaHeader(page, "Your data");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Your data",
    );
    await expect(
      page.getByRole("button", { name: "Export personal data", exact: true }),
    ).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/personal-data-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("navigation", { name: "Your data", exact: true })
      .getByRole("link", { name: "Custom references", exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Custom references",
    );
    await expect(page.locator(".nav-menu > summary")).toHaveAttribute(
      "data-active",
      "true",
    );
    await page
      .getByRole("link", { name: "Batchwise home", exact: true })
      .click();
    await expect(page).toHaveURL(browseUrl);
    await expect(page.locator(".tile")).toHaveCount(48);
    await page.locator(".nav-menu > summary").click();
    await page.getByRole("link", { name: "Settings", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(page.locator(".nav-menu")).not.toHaveAttribute("open");
    await expect(page.locator(".nav-menu > summary")).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      JSON.stringify(
        await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            .filter(
              (el) =>
                el.getBoundingClientRect().right > innerWidth + 1 &&
                el.getBoundingClientRect().width > 0,
            )
            .map((el) => ({
              tag: el.tagName,
              cls: el.className,
              right: el.getBoundingClientRect().right,
            }))
            .slice(0, 15),
        ),
      ),
    ).toBe(width);
  });
}

test("location saves independently, survives reload, and returns to the canonical refresh form", async ({
  page,
}) => {
  let refreshRequests = 0;
  let statusRequests = 0;
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/datasets/flyers/refresh") refreshRequests++;
    if (path === "/api/datasets") statusRequests++;
  });
  await page.goto(
    "/settings?" +
      new URLSearchParams({
        from: "/?q=Apples&sort=price&province=ON&category=produce",
        returnTo: "/data#update",
      }),
  );
  await page.getByLabel("Flyer postal code").fill("k1a 0b1");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(
    page.getByText(
      "Location updated: K1A0B1. New flyers have not been downloaded.",
    ),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/user-data")).json()).records.find(
          (record: { key: string }) => record.key === "flyer:filters:v1",
        )?.value,
    )
    .toContain("postal=K1A0B1");
  expect(refreshRequests).toBe(0);
  expect(statusRequests).toBe(0);
  await expect(page).toHaveURL(/postal%3DK1A0B1/);
  await page.reload();
  await expect(page.getByLabel("Flyer postal code")).toHaveValue("K1A0B1");
  await page
    .getByRole("link", { name: "Return to flyers & analysis", exact: true })
    .click();
  await expect(page).toHaveURL(/\/data\?from=.*#update$/);
  await expect(
    page.getByRole("textbox", { name: "Postal code", exact: true }),
  ).toHaveValue("K1A0B1");
  expect(refreshRequests).toBe(0);
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(/\/\?q=Apples/);
  for (const value of [
    "postal=K1A0B1",
    "q=Apples",
    "sort=price",
    "province=ON",
    "category=produce",
  ])
    expect(page.url()).toContain(value);
});

test("Settings ignores an external return destination", async ({ page }) => {
  await page.goto(
    "/settings?returnTo=https%3A%2F%2Fexample.com&from=https%3A%2F%2Fexample.com",
  );
  await expect(
    page.getByRole("link", { name: "Update flyers for this location" }),
  ).toHaveAttribute("href", /^\/data\?from=.*#update$/);
  await expect(
    page.getByRole("link", { name: "Return to flyers & analysis" }),
  ).toHaveCount(0);
});

test("a failed latest fetch does not replace the last successful timestamp", async ({
  page,
}) => {
  await page.route("**/api/datasets", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.flyers = {
      finished_at: "2026-11-21T12:00:00Z",
      status: "failed",
      rows: 10,
    };
    body.overview.history.flyers = [
      {
        ...body.overview.history.flyers[0],
        id: 2,
        started_at: "2026-11-21T11:00:00Z",
        finished_at: "2026-11-21T12:00:00Z",
        status: "failed",
      },
      {
        ...body.overview.history.flyers[0],
        id: 1,
        started_at: "2026-11-20T11:00:00Z",
        finished_at: "2026-11-20T12:00:00Z",
        status: "ok",
      },
    ];
    await route.fulfill({ response, json: body });
  });
  await page.goto("/data");
  const freshness = page
    .locator(".flyer-refresh")
    .getByText(/Last successful update:/);
  await expect(freshness).toContainText("Nov 20");
  await expect(freshness).not.toContainText("Nov 21");
});
