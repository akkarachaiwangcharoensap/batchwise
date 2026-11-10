import { test, expect } from "@playwright/test";

for (const width of [320, 390, 1280]) {
  test(`landing page explains shopping and keeps navigation usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/welcome");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Plan your next grocery shop.",
    );
    await expect(page.locator(".welcome-steps > li")).toHaveCount(4);
    await page.getByText("Where is my list saved?", { exact: true }).click();
    await expect(page.locator(".welcome-notes")).toContainText(
      "They do not sync between devices",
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
      .getByRole("link", { name: "Browse flyers", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(page.locator(".tile").first()).toBeVisible();
    await page.getByRole("link", { name: "Flyers home", exact: true }).click();
    await expect(page).toHaveURL(/\/welcome$/);
    await page
      .getByRole("main")
      .getByRole("link", { name: "Open watchlist", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(
      page.getByRole("heading", { name: "Deal watchlist" }),
    ).toBeVisible();
  });
}
