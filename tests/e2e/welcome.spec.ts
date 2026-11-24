import { test, expect, navigateViaHeader } from "./fixtures";

for (const width of [320, 390, 1280]) {
  test(`landing page explains shopping and keeps navigation usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/welcome");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Find offers. Plan your grocery shop.",
    );
    await expect(page.locator(".welcome-steps > li")).toHaveCount(3);
    await expect(page.locator(".welcome-features > li")).toHaveCount(6);
    for (const title of [
      "Find current offers",
      "Revisit past weeks",
      "Compare prices",
      "Keep a grocery watchlist",
      "Adjust item details",
      "Keep your data up to date",
    ])
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    await page.getByText("Where is my list saved?", { exact: true }).click();
    await expect(page.locator(".welcome-notes")).toContainText(
      "Profiles do not sync between devices",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/welcome-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("main")
      .getByRole("link", { name: "Browse current flyers", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/period=current/);
    await expect(page.locator(".tile").first()).toBeVisible();
    await page.getByRole("link", { name: "Flyers home", exact: true }).click();
    await expect(page).toHaveURL(/period=current/);
    await navigateViaHeader(page, "How it works");
    await expect(page).toHaveURL(/\/welcome$/);
    await page
      .getByRole("main")
      .getByRole("link", { name: "View previous flyers", exact: true })
      .click();
    await expect(page).toHaveURL(/period=past/);
    await expect(
      page.getByRole("heading", {
        name: "Flyer history",
        exact: true,
        level: 1,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Browse by week", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Flyers home", exact: true }).click();
    await expect(page).toHaveURL(/period=past/);
    await navigateViaHeader(page, "How it works");
    await page
      .getByRole("main")
      .getByRole("link", { name: /Open watchlist/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(
      page.getByRole("heading", { name: "Deal watchlist" }),
    ).toBeVisible();
  });
}
