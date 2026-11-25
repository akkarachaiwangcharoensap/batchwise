import { test, expect } from "./fixtures";

for (const width of [320, 390, 1280]) {
  test(`data tabs preserve context, state and history at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/data?from=%2F%3Fq%3DApples&example=keep");
    const update = page.getByRole("tab", { name: "Fetch Flyers" });
    const stored = page.getByRole("tab", { name: "Stored data", exact: true });
    const sources = page.getByRole("tab", { name: "Sources & tools" });
    await expect(update).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    await expect(
      page.getByRole("heading", { name: "Stored data" }),
    ).toHaveCount(0);
    await update.focus();
    await update.press("ArrowRight");
    await expect(
      page.getByRole("tab", { name: "Offer Analysis" }),
    ).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(stored).toBeFocused();
    await expect(stored).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/tab=storage/);
    await expect(
      page.getByRole("heading", { name: "Storage by category" }),
    ).toBeVisible();
    await stored.press("End");
    await expect(sources).toBeFocused();
    await page.getByText("Update reference data", { exact: true }).click();
    const force = page.getByRole("checkbox", {
      name: "Re-download even if unchanged",
    });
    await force.check();
    await sources.press("Home");
    await expect(update).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Browse offers", exact: true }),
    ).toHaveAttribute("href", "/?q=Apples");
    await page.goBack();
    await expect(sources).toHaveAttribute("aria-selected", "true");
    await expect(force).toBeChecked();
    await page.goBack();
    await expect(stored).toHaveAttribute("aria-selected", "true");
    expect(new URL(page.url()).searchParams.get("example")).toBe("keep");
    expect(new URL(page.url()).searchParams.get("from")).toBe("/?q=Apples");
    await page.reload();
    await expect(stored).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("heading", { name: "Storage by category" }),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/data-storage-tabs-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await sources.click();
    await page.screenshot({
      path: `test-results/data-source-tabs-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

for (const [hash, tab] of [
  ["update", "Fetch Flyers"],
  ["stored-data", "Stored data"],
  ["analysis", "Offer Analysis"],
  ["weekly-analysis-title", "Offer Analysis"],
  ["sources", "Sources & tools"],
]) {
  test(`legacy #${hash} links open the appropriate tab`, async ({ page }) => {
    await page.goto(`/data#${hash}`);
    await expect(
      page.getByRole("tab", { name: tab, exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toHaveCount(1);
  });
}

test("storage categories show measured bytes, shares and unavailable data without a disclosure", async ({
  page,
}) => {
  await page.route("**/api/datasets", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.overview.storage = [
      { id: "flyers", label: "Flyers", bytes: 1048576 },
      { id: "statscan", label: "Monthly averages", bytes: 2097152 },
      { id: "benchmark", label: "Price comparisons", bytes: null },
    ];
    const file = {
      id: "fixture",
      name: "fixture",
      modified_at: "2026-11-24T12:00:00Z",
    };
    body.overview.files = {
      backups: [{ ...file, bytes: 524288 }],
      downloads: [{ ...file, bytes: 262144 }],
    };
    await route.fulfill({ response, json: body });
  });
  await page.goto("/data?tab=storage");
  const storage = page.getByRole("region", { name: "Storage by category" });
  await expect(storage).toBeVisible();
  await expect(storage.locator(".storage-heading")).toContainText("3.8 MB");
  const rows = storage.locator(".storage-legend li");
  await expect(rows).toHaveCount(5);
  for (const [index, size, share] of [
    [0, "1.0 MB", "26.7%"],
    [1, "2.0 MB", "53.3%"],
    [2, "Not loaded", null],
    [3, "512.0 KB", "13.3%"],
    [4, "256.0 KB", "6.7%"],
  ] as const) {
    await expect(rows.nth(index)).toContainText(size);
    if (share) await expect(rows.nth(index)).toContainText(share);
    else await expect(rows.nth(index).locator("small")).toHaveCount(0);
  }
  await expect(storage).toContainText(
    "Analysis files, personal data and logs are not included",
  );
});
