import { test, expect } from "./fixtures";

test("focus keeps fresh and in-flight results; explicit updates and item/back navigation still work", async ({
  page,
}) => {
  let itemRequests = 0;
  let statusRequests = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/datasets") statusRequests++;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/items?*", async (route) => {
    itemRequests++;
    if (itemRequests === 1) await held;
    await route.continue();
  });
  await page.clock.install();
  await page.goto("/?q=Apples&province=ON");
  await expect.poll(() => itemRequests).toBe(1);
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("focus"));
  });
  release();
  await expect(page.locator(".tile")).toHaveCount(48);
  expect(itemRequests).toBe(1);
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("focus"));
  });
  // Wait for a response to an explicit update, also allowing any unintended focus requests to arrive.
  const updated = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/items",
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await updated;
  await expect(page.locator(".tile")).toHaveCount(48);
  expect(itemRequests).toBe(2);
  expect(statusRequests).toBe(0);
  await page.clock.setSystemTime(new Date(Date.now() + 61_000));
  const staleRefresh = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/items",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await staleRefresh;
  expect(itemRequests).toBe(3);
  for (let i = 0; i < 2; i++) {
    await page.locator(".tile__link").first().click();
    await expect(page.locator("main.detail h1")).toBeVisible();
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page.locator(".tile")).toHaveCount(48);
    await expect(page).toHaveURL(/q=Apples/);
  }
  expect(statusRequests).toBe(0);
  expect(errors).toEqual([]);
});
