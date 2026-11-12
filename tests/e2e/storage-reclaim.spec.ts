import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`storage can be reclaimed after all updates are deleted at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const compacted = new Set<string>();
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.overview.flyerItems = 0;
      body.overview.flyerUpdates = [];
      body.overview.comparisonUpdates = [];
      body.overview.comparisonResults = [];
      body.datasets.matcher = null;
      body.flyers = null;
      body.overview.storage = [
        {
          id: "flyers",
          label: "Flyers",
          bytes: compacted.has("flyers") ? 65536 : 2097152,
        },
        {
          id: "benchmark",
          label: "Price comparisons",
          bytes: compacted.has("matcher") ? 65536 : 8388608,
        },
      ];
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      expect(Object.keys(body)).toEqual(["compact"]);
      compacted.add(body.compact);
      await route.fulfill({
        json: { compacted: true, reclaimedBytes: 1048576, storageAfter: 65536 },
      });
    });
    await page.goto("/data");
    await expect(
      page.locator(".data-stat").first().locator("strong"),
    ).toHaveText("0");
    await expect(
      page.getByText("No flyer updates have been recorded yet.", {
        exact: true,
      }),
    ).toBeVisible();
    for (const label of ["Flyers", "Price comparisons"]) {
      await page
        .getByRole("button", {
          name: `Reclaim space for ${label}`,
          exact: true,
        })
        .click();
      const row = page
        .locator(".storage-legend li")
        .filter({ has: page.getByText(label, { exact: true }) });
      await expect(row.locator("strong")).toHaveText("64.0 KB");
    }
    await expect(page.locator(".data-removal-feedback")).toContainText(
      "reclaimed 1.0 MB",
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/storage-reclaimed-${width}.png`,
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
