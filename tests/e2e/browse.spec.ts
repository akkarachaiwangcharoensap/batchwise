import { test, expect } from "@playwright/test";
for (const width of [390, 1280]) {
  test(`browse, benchmark filter, item and back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".tile")).toHaveCount(48);
    if (width < 900) {
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Filters" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(
        page.getByRole("button", { name: "Show 350 items" }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name: "Fresh 350", exact: true }),
      ).toBeFocused();
    }
    await page.getByRole("button", { name: /Below average/ }).click();
    if (width < 900)
      await page.getByRole("button", { name: "Show 350 items" }).click();
    await expect(page).toHaveURL(/comparison=below_benchmark/);
    await expect(page.locator(".benchmark-badge").first()).toContainText(
      "below StatCan avg",
    );
    await page.getByRole("button", { name: "Show 48 more" }).click();
    await expect(page.locator(".tile")).toHaveCount(96);
    await page.locator(".tile__link").first().click();
    await expect(
      page.getByRole("heading", { name: "Compared to Statistics Canada" }),
    ).toBeVisible();
    await expect(
      page.getByText("No conditions detected", { exact: false }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(page.locator(".tile")).toHaveCount(96);
    await page.screenshot({
      path: `test-results/browse-${width}.png`,
      fullPage: false,
    });
    // More than 200 results must remain reachable without changing the API cap.
    for (let n = 0; n < 3; n++) {
      await page.getByRole("button", { name: "Show 48 more" }).click();
      await expect(page.locator(".tile")).toHaveCount(144 + n * 48);
    }
    await expect(page.locator(".tile")).toHaveCount(240);
  });
}
test("background matching action reports its result", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Data ·", { exact: false }).click();
  await page
    .getByRole("button", { name: "Re-run matching", exact: true })
    .click();
  await expect(page.getByText(/matcher: done/)).toBeVisible({ timeout: 20000 });
});

test("external source changes hide cached benchmarks until matching catches up", async ({
  page,
}) => {
  const { default: Database } = await import("better-sqlite3");
  await page.goto("/");
  await expect(page.locator(".benchmark-badge").first()).toBeVisible();
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.prepare(
    "UPDATE items SET price=3,calc_unit_price=.3,updated_at='2099-01-01 00:00:00' WHERE id=1",
  ).run();
  db.close();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".benchmark-badge")).toHaveCount(0);
  await page.getByText("Data ·", { exact: false }).click();
  await page
    .getByRole("button", { name: "Re-run matching", exact: true })
    .click();
  await expect(page.locator(".benchmark-badge").first()).toBeVisible({
    timeout: 20000,
  });
});

test("refresh routes reject unexpected inputs and cross-origin requests", async ({
  request,
}) => {
  const denied = await request.post("/api/datasets/matcher/refresh", {
    headers: { Origin: "https://evil.test" },
    data: { force: false },
  });
  expect(denied.status()).toBe(403);
  const invalid = await request.post("/api/datasets/matcher/refresh", {
    data: { path: "/tmp/untrusted" },
  });
  expect(invalid.status()).toBe(400);
  const missing = await request.get("/api/jobs/not-a-valid-id");
  expect(missing.status()).toBe(404);
});
