import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`source deletion automatically reclaims storage at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let removed = false;
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.overview) delete body.overview.history;
      body.overview.flyerItems = removed ? 0 : 3;
      body.overview.flyerUpdates = removed
        ? []
        : [
            {
              id: 1,
              started_at: "2026-11-10T12:00:00Z",
              status: "ok",
              items_written: 3,
              remaining_items: 3,
              error_count: 0,
            },
          ];
      body.overview.comparisonUpdates = [];
      body.overview.storage = [
        { id: "flyers", label: "Flyers", bytes: removed ? 65536 : 2097152 },
      ];
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      expect(body.compact).toBeUndefined();
      if (body.fingerprint) removed = true;
      await route.fulfill({
        json: {
          fingerprint: "a".repeat(64),
          items: 3,
          flyers: 1,
          entries: 1,
          dependencies: { items: 3, comparisons: 33, archived: 0, entries: 1 },
          removed,
          compacted: removed,
          reclaimedBytes: removed ? 2031616 : 0,
        },
      });
    });
    await page.goto("/data");
    await page
      .getByText("Storage breakdown & comparison coverage", { exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: /Reclaim space/ }),
    ).toHaveCount(0);
    await expect(page.locator(".storage-legend strong")).toHaveText("2.0 MB");
    await page
      .getByRole("button", { name: "Delete all flyer data", exact: true })
      .click();
    await expect(page.locator(".data-cascade-preview")).toContainText("33");
    await page
      .getByRole("button", {
        name: "Clear all data in this dataset",
        exact: true,
      })
      .click();
    await expect(page.locator(".storage-legend strong")).toHaveText("64.0 KB");
    await expect(page.locator(".data-removal-feedback")).toContainText(
      "reclaimed",
    );
    await expect(page.locator(".data-removal-feedback")).toContainText(
      "with dependent comparisons",
    );
    await expect(
      page.locator(".data-stat").first().locator("strong"),
    ).toHaveText("0");
    await page.screenshot({
      path: `test-results/automatic-storage-cleanup-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.unrouteAll({ behavior: "wait" });
  });
}

test("compaction endpoint preserves records and rejects unsupported datasets", async ({
  request,
}) => {
  const before = await (await request.get("/api/datasets")).json();
  const invalid = await request.post("/api/datasets/cleanup", {
    data: { compact: "unknown" },
  });
  expect(invalid.status()).toBe(400);
  for (const compact of ["flyers", "matcher", "statscan"]) {
    const response = await request.post("/api/datasets/cleanup", {
      data: { compact },
    });
    expect(response.status(), await response.text()).toBe(200);
    expect((await response.json()).compacted).toBe(true);
    const after = await (await request.get("/api/datasets")).json();
    expect(after.flyers.rows).toBe(before.flyers.rows);
    expect(after.datasets.generation).toBe(before.datasets.generation);
    expect(after.overview.comparisonResults).toEqual(
      before.overview.comparisonResults,
    );
  }
});
