import { test, expect } from "./fixtures";

for (const width of [320, 1280]) {
  test(`save feedback keeps the page still at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/welcome");
    const indicator = page.locator(".save-status");
    await expect(indicator).toHaveAttribute("data-state", "idle");
    await page.clock.install();
    const layout = () =>
      page.evaluate(() => ({
        height: document.documentElement.scrollHeight,
        mainTop: document.querySelector("main")!.getBoundingClientRect().top,
        navHeight: document.querySelector(".site-nav")!.getBoundingClientRect()
          .height,
        indicatorWidth: document
          .querySelector(".save-status")!
          .getBoundingClientRect().width,
      }));
    const before = await layout();

    // Exercise repeated real confirmation events, including timer renewal.
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => window.dispatchEvent(new Event("flyer:saved")));
      await expect(indicator).toHaveAttribute("data-state", "saved");
      await expect(indicator.locator('[data-icon="check"]')).toBeVisible();
      await expect(indicator).toHaveAttribute("title", "Changes saved");
      expect(await layout()).toEqual(before);
      await page.clock.runFor(3000);
    }
    await expect(indicator).toHaveAttribute("data-state", "saved");
    await page.clock.runFor(501);
    await expect(indicator).toHaveAttribute("data-state", "idle");
    expect(await layout()).toEqual(before);
    await expect(page.locator(".user-save-status")).toHaveCount(0);
    await expect(page.getByText("Saved.", { exact: true })).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("pending and failed saves never show a success icon; retry confirms after persistence", async ({
  page,
}) => {
  await page.goto("/item/2");
  await expect(page.locator(".save-status")).toHaveAttribute(
    "data-state",
    "idle",
  );
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/user-data", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await gate;
    await route.fulfill({
      status: 503,
      json: { error: "Temporary save failure" },
    });
  });
  await page
    .getByRole("button", { name: /Add Apples 1 kg to watchlist/ })
    .click();
  await expect(page.locator(".save-status")).toHaveAttribute(
    "data-state",
    "saving",
  );
  await expect(
    page.locator('.save-status [data-icon="refresh"]'),
  ).toBeVisible();
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  release();
  await expect(page.locator(".user-data-status")).toContainText(
    "Temporary save failure",
  );
  await expect(page.locator(".save-status")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(page.locator('.save-status [data-icon="check"]')).toHaveCount(0);
  await page.unroute("**/api/user-data");
  await page
    .locator(".user-data-status")
    .getByRole("button", { name: "Retry", exact: true })
    .click();
  await expect(page.locator(".save-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  const snapshot = await (await page.request.get("/api/user-data")).json();
  expect(
    snapshot.records.some(
      (row: { key: string }) => row.key === "flyer:shopping-plan:v1",
    ),
  ).toBe(true);
});
