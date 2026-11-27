import { test, expect } from "./fixtures";
import { mockFlyerCatalog } from "./flyer-catalog";

for (const width of [320, 390, 1280]) {
  test(`first fetch guides selection and returns to Browse with filters at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let missing = true;
    await page.route("**/api/items?*", (route) =>
      missing
        ? route.fulfill({
            status: 503,
            json: {
              error: "Flyer data is unavailable.",
              code: "flyer_data_missing",
            },
          })
        : route.continue(),
    );
    const browse = "/?q=Apples&postal=K1N7K8&province=ON";
    await page.goto(browse);
    await expect(
      page.getByRole("heading", { name: "Fetch your first flyers" }),
    ).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "Can’t show flyer items" }),
    ).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("flyer_ingest.py");
    const fetchLink = page.getByRole("link", {
      name: "Fetch flyers",
      exact: true,
    });
    expect(
      new URL(
        (await fetchLink.getAttribute("href"))!,
        page.url(),
      ).searchParams.get("from"),
    ).toBe(browse);
    await mockFlyerCatalog(page);
    let submitted = false;
    await page.route("**/api/datasets/flyers/refresh", async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        force: false,
        postal: "K1N7K8",
        flyerIds: ["1"],
      });
      submitted = true;
      missing = false;
      await route.fulfill({
        status: 202,
        json: {
          id: "first-fetch",
          dataset: "flyers",
          status: "done",
          stage: "done",
          message: "Flyers fetched",
        },
      });
    });
    await fetchLink.click();
    await page
      .getByRole("button", { name: "Find stores & flyers", exact: true })
      .click();
    await page.getByRole("checkbox", { name: /Fixture Market/ }).check();
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await page
      .getByRole("button", { name: "Review 1 flyer", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Fetch selected flyers (1)", exact: true })
      .click();
    await expect.poll(() => submitted).toBe(true);
    await page
      .getByRole("link", { name: "Browse offers", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp("q=Apples"));
    await expect(page.locator("article.tile").first()).toBeVisible();
    expect(new URL(page.url()).searchParams.get("province")).toBe("ON");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

test("read failures retain Retry and do not look like initial setup", async ({
  page,
}) => {
  let failed = true;
  await page.route("**/api/items?*", (route) =>
    failed
      ? route.fulfill({
          status: 500,
          json: { error: "The flyer database could not be read." },
        })
      : route.continue(),
  );
  await page.goto("/?period=current");
  await expect(page.locator(".state[role=alert]")).toContainText(
    "The flyer database could not be read.",
  );
  await expect(
    page.getByRole("heading", { name: "Fetch your first flyers" }),
  ).toHaveCount(0);
  failed = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.locator("article.tile").first()).toBeVisible();
});
