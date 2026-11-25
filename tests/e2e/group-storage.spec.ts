import { test, expect } from "./fixtures";

for (const width of [320, 390, 1280]) {
  test(`group sizes and shared panel spacing remain readable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const run = {
        started_at: "2026-11-24T12:00:00Z",
        status: "ok",
        items_written: 500,
        error_count: 0,
      };
      body.overview = {
        ...body.overview,
        history: undefined,
        flyerItems: 100,
        monthlyRecords: 50,
        storage: [
          { id: "flyers", label: "Flyers", bytes: 2 * 1024 ** 2 },
          { id: "statscan", label: "Monthly averages", bytes: 1024 ** 2 },
          { id: "benchmark", label: "Price comparisons", bytes: 8 * 1024 ** 2 },
        ],
        comparisonResults: [{ status: "below_benchmark", records: 400 }],
        flyerUpdates: [
          { ...run, id: 1, remaining_items: 25, dependent_comparisons: 100 },
          { ...run, id: 2, remaining_items: 0, dependent_comparisons: 0 },
          { ...run, id: 3 },
          { ...run, id: 4, remaining_items: 75, dependent_comparisons: 300 },
        ],
        monthlyUpdates: [
          {
            id: 2,
            finished_at: run.started_at,
            rows_read: 500,
            remaining_records: 10,
            dependent_comparisons: 200,
            first_month: "2026-01",
            last_month: "2026-10",
          },
        ],
      };
      await route.fulfill({ response, json: body });
    });
    await page.goto("/data?tab=storage");
    const flyers = page.getByRole("region", {
      name: "Flyer fetch groups",
      exact: true,
    });
    const monthly = page.getByRole("region", {
      name: "Monthly-average import groups",
      exact: true,
    });
    await expect(flyers.locator(".data-group-database")).toHaveText(
      "2.00 MB database",
    );
    const groups = flyers.locator(".data-group-storage");
    await expect(groups.first()).toContainText(
      "Estimated retained size 2.50 MB",
    );
    await expect(groups.first().locator("dd")).toHaveText([
      "0.50 MB",
      "2.00 MB",
    ]);
    await expect(groups.nth(1)).toContainText("Estimated retained size 0 MB");
    await expect(groups.nth(2)).toContainText("Unavailable");
    await expect(monthly.locator(".data-group-database")).toHaveText(
      "1.00 MB database",
    );
    await expect(monthly.locator(".data-group-storage")).toContainText(
      "Estimated retained size 4.20 MB",
    );
    await expect(monthly.locator(".data-group-storage dd")).toHaveText([
      "0.20 MB",
      "4.00 MB",
    ]);
    await flyers
      .getByRole("button", { name: "About flyer group sizes", exact: true })
      .click();
    await expect(page.getByRole("tooltip")).toContainText(
      "proportional to its retained record count",
    );
    await expect(page.getByRole("tooltip")).toContainText("can overlap");
    await page.keyboard.press("Escape");
    const panelPadding = await page
      .locator("#stored-data")
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.paddingTop,
          style.paddingRight,
          style.paddingBottom,
          style.paddingLeft,
        ];
      });
    expect(new Set(panelPadding).size).toBe(1);
    expect(panelPadding[0]).toBe(width < 640 ? "20px" : "28px");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await page.screenshot({
      path: `test-results/group-storage-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await flyers.getByRole("button", { name: "Next", exact: true }).click();
    await expect(groups.first()).toContainText(
      "Estimated retained size 7.50 MB",
    );
    await expect(groups.first().locator("dd")).toHaveText([
      "1.50 MB",
      "6.00 MB",
    ]);
    await page.getByRole("tab", { name: "Fetch Flyers" }).click();
    for (const section of await page
      .locator("#data-panel-update > section")
      .all()) {
      await expect(section).toHaveCSS("padding-top", panelPadding[0]);
      await expect(section).toHaveCSS("padding-left", panelPadding[0]);
    }
    await page.goto("/settings");
    await expect(page.locator(".settings-section").first()).toHaveCSS(
      "padding-top",
      panelPadding[0],
    );
    await expect(page.locator(".settings-section").first()).toHaveCSS(
      "padding-left",
      panelPadding[0],
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}
