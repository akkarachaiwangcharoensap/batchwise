import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`settings summarizes storage and recorded updates at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.overview = {
        storage: [
          { id: "flyers", label: "Flyers", bytes: 1048576 },
          { id: "statscan", label: "Monthly averages", bytes: 2097152 },
          { id: "benchmark", label: "Price comparisons", bytes: null },
        ],
        flyerUpdates: [
          {
            id: 2,
            started_at: "2026-11-09T12:00:00Z",
            finished_at: "2026-11-09T12:01:00Z",
            status: "partial",
            items_written: 250,
            error_count: 1,
          },
          {
            id: 1,
            started_at: "2026-11-02T12:00:00Z",
            finished_at: "2026-11-02T12:01:00Z",
            status: "ok",
            items_written: 500,
            error_count: 0,
          },
        ],
      };
      await route.fulfill({ response, json: body });
    });
    await page.goto("/data");
    await expect(
      page.getByRole("heading", { name: "Fetched data" }),
    ).toBeVisible();
    await expect(page.locator(".data-stats")).toContainText("3.0 MB");
    await page
      .getByText("Storage breakdown & comparison coverage", { exact: true })
      .click();
    await expect(page.locator(".storage-legend")).toContainText("Not loaded");
    await expect(page.locator(".update-bars > li")).toHaveCount(2);
    await expect(page.locator(".update-bars > li").first()).toContainText(
      "Partly completed",
    );
    await expect(
      page.getByRole("region", { name: "Flyer fetch groups", exact: true }),
    ).toContainText("not new items or a price history");
    await expect(
      page
        .locator(".update-bars > li")
        .first()
        .locator(".update-bar-track > span"),
    ).toHaveAttribute("style", "width: 50%;");
    const groupRow = await page
      .locator(".update-bars > li")
      .first()
      .boundingBox();
    expect(groupRow!.height).toBeLessThan(140);
    const toggle = page.locator(".data-derived > summary");
    await expect(toggle).toHaveCSS("list-style-type", "none");
    await expect(toggle.locator(".disclosure-show")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Stored files", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Tools & source information",
        exact: true,
      }),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/settings-data-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(await page.locator("main").innerText()).not.toContain("—");
  });
}

test("selected comparison is dimmed and cannot be reselected", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(".tile")
    .first()
    .getByRole("button", { name: /Add .* to watchlist/ })
    .click();
  await page.goto("/plan");
  const row = page.locator(".watch-row").first();
  await row.getByText("Compare other offers", { exact: true }).click();
  const selected = row.locator(".watch-alternative.is-selected");
  await expect(selected).toHaveCount(1);
  await expect(
    selected.getByRole("button", { name: "Selected", exact: true }),
  ).toBeDisabled();
  await expect(selected.locator(":scope > span")).toHaveCSS("opacity", "0.55");
  await page.getByText("Group settings", { exact: true }).click();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/watchlist-settings-${width}.png`,
      fullPage: true,
    });
  }
});
