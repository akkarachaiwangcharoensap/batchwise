import { test, expect, navigateViaHeader } from "./fixtures";

for (const width of [320, 390, 1280]) {
  test(`landing page explains shopping and keeps navigation usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/welcome");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Buy with a plan. Keep more.",
    );
    await expect(page.locator(".welcome-steps > li")).toHaveCount(3);
    await expect(page.locator(".welcome-steps .scene-art")).toHaveCount(3);
    for (const title of [
      "Find current offers",
      "Compare prices",
      "Keep a grocery watchlist",
    ])
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Review offers with AI", exact: true }),
    ).not.toBeVisible();
    await page.getByText("More tools & features", { exact: true }).click();
    await expect(page.locator(".welcome-features > li")).toHaveCount(7);
    for (const title of [
      "Find current offers",
      "Revisit past weeks",
      "Compare prices",
      "Explore monthly price trends",
      "Keep a grocery watchlist",
      "Adjust item details",
      "Use your own reference prices",
      "Download new flyers",
      "Review offers with AI",
      "Back up your lists and settings",
    ])
      await expect(
        page.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    await page
      .getByText("How do saves and backups work?", { exact: true })
      .click();
    await expect(page.locator(".welcome-notes")).toContainText(
      "devices do not sync automatically",
    );
    await expect(page.getByRole("main")).not.toContainText("—");
    await expect(page.locator(".welcome-features p").first()).toHaveCSS(
      "font-size",
      "16px",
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
    await page
      .getByRole("link", { name: "Batchwise home", exact: true })
      .click();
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
    await page
      .getByRole("link", { name: "Batchwise home", exact: true })
      .click();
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
