import { test, expect } from "./fixtures";
import { editSavedPlan } from "./personal-data";

for (const width of [320, 390, 768, 1024, 1280]) {
  test(`Batchwise shopping layout and keyboard navigation at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/plan");
    await page
      .getByRole("combobox", { name: "Add a grocery", exact: true })
      .fill("Rice");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await expect(page.locator(".watch-row")).toHaveCount(1);
    await editSavedPlan(page, (plan) => {
      plan.lists[0].entries = Array.from({ length: 120 }, (_, index) => ({
        id: `brand-layout-${index}`,
        name: `Grocery ${index}`,
        query: `Grocery ${index}`,
        checked: false,
        amount: 1,
        unit: "offer",
        deal: null,
      }));
    });
    await page.goto("/welcome");
    const home = page.getByRole("link", {
      name: "Batchwise home",
      exact: true,
    });
    await expect(home).toBeVisible();
    await expect(page).toHaveTitle("How it works · Batchwise");
    const watchlist = page.getByRole("link", {
      name: "Deal watchlist, 120 items",
      exact: true,
    });
    await expect(watchlist).toBeVisible();
    await expect(watchlist.locator(".badge")).toHaveText("120");
    if (width >= 390)
      await expect(home.locator(".app-logo__name")).toBeVisible();

    const identity = (await page.locator(".site-nav__identity").boundingBox())!;
    const browse = (await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Browse", exact: true })
      .boundingBox())!;
    if (width >= 900)
      expect(identity.x + identity.width).toBeLessThanOrEqual(browse.x);
    else expect(identity.y + identity.height).toBeLessThanOrEqual(browse.y);
    for (const control of [
      home,
      watchlist,
      page.locator(".nav-menu > summary"),
    ])
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await home.focus();
    await page.keyboard.press("Shift+Tab");
    const skip = page.getByRole("link", {
      name: "Skip to content",
      exact: true,
    });
    await expect(skip).toBeFocused();
    await skip.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    await page.goto("/?period=current&q=Apples&province=ON");
    const tile = page.locator("article.tile").first();
    await expect(tile.locator(".tile__price")).toContainText("$2.00");
    const comparison = tile.locator(".benchmark-badge");
    await comparison.locator("summary").click();
    await expect(comparison).toContainText("Ontario");
    await expect(comparison).toContainText("confidence");
    await expect(comparison.locator("figcaption")).toContainText("calculated");
    expect((await tile.locator(".tile__price").boundingBox())!.y).toBeLessThan(
      (await comparison.boundingBox())!.y,
    );
    const tracks = await comparison
      .locator(".comparison-bar__track")
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          y: node.getBoundingClientRect().y,
          width: node.getBoundingClientRect().width,
        })),
      );
    expect(tracks).toHaveLength(2);
    expect(Math.abs(tracks[0].width - tracks[1].width)).toBeLessThan(1);
    if (width <= 390) expect(tracks[1].y).toBeGreaterThan(tracks[0].y);
    else expect(Math.abs(tracks[0].y - tracks[1].y)).toBeLessThan(1);
    await home.click();
    await expect(page).toHaveURL(/period=current/);
    await expect(page).toHaveURL(/q=Apples/);
    await expect(page).toHaveURL(/province=ON/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/batchwise-browse-${width}.png`,
    });
    await tile.screenshot({ path: `test-results/batchwise-card-${width}.png` });
  });
}

test("empty current flyers offer an update route with Browse context", async ({
  page,
}) => {
  const response = await page.request.get("/api/items?period=current");
  const data = await response.json();
  await page.route("**/api/items?**", (route) =>
    route.fulfill({
      json: {
        ...data,
        items: [],
        total: 0,
        meta: { ...data.meta, totalPeriodItems: 0 },
      },
    }),
  );
  await page.goto("/?period=current");
  await expect(
    page.getByRole("heading", { name: "No flyer data yet" }),
  ).toBeVisible();
  const update = page.getByRole("link", { name: "Update flyers", exact: true });
  await expect(update).toHaveAttribute(
    "href",
    /from=.*period.*current.*#update/,
  );
  await update.click();
  await expect(page).toHaveURL(/\/data\?from=.*#update$/);
});
