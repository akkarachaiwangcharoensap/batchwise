import { test, expect } from "./fixtures";
for (const width of [390, 1280])
  test(`average filter persists and resets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?q=Apples&province=ON");
    await expect(page.locator(".tile")).toHaveCount(48);
    if (width < 900)
      await page.getByRole("button", { name: /^Filters/ }).click();
    const select = page.getByRole("combobox", {
      name: "Price vs average",
      exact: true,
    });
    await select.selectOption("below");
    await expect(page).toHaveURL(/average=below/);
    if (width < 900) await page.keyboard.press("Escape");
    await expect(page.locator(".tile").first()).toBeVisible();
    await expect(page.locator(".benchmark-badge").first()).toContainText(
      "below",
    );
    await page.reload();
    if (width < 900)
      await page.getByRole("button", { name: /^Filters/ }).click();
    await expect(select).toHaveValue("below");
    await select.selectOption("above");
    await expect(page).toHaveURL(/average=above/);
    if (width < 900) await page.keyboard.press("Escape");
    await expect(page.locator(".tile")).toHaveCount(0);
    if (width < 900)
      await page.getByRole("button", { name: /^Filters/ }).click();
    await select.selectOption("any");
    await expect(page).not.toHaveURL(/average=/);
    if (width < 900) await page.keyboard.press("Escape");
    await expect(page.locator(".tile")).toHaveCount(48);
  });

test("average results ignore unrelated notifications, focus and timers but refresh after reference changes", async ({
  page,
}) => {
  let requests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/items") requests++;
  });
  await page.clock.install();
  await page.goto("/?average=below&province=ON");
  await expect(page.locator(".tile")).toHaveCount(48);
  const initial = requests;
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) {
      window.dispatchEvent(new Event("flyer:benchmark-choice"));
      window.dispatchEvent(new Event("focus"));
    }
  });
  await page.clock.fastForward(120000);
  expect(requests).toBe(initial);
  const snapshot = await (await page.request.get("/api/user-data")).json();
  const key = "flyer:custom-references:v1";
  const old = snapshot.records.find(
    (record: { key: string }) => record.key === key,
  );
  const result = await page.request.patch("/api/user-data", {
    data: {
      changes: [
        {
          key,
          version: old?.version ?? 0,
          value: JSON.stringify([
            {
              id: "custom:refresh-test",
              name: "Unrelated catalog point",
              price: 5,
              quantity: 1,
              unit: "kg",
              date: "",
              area: "",
              notes: "",
            },
          ]),
        },
      ],
    },
  });
  expect(result.ok()).toBe(true);
  const response = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/items",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await response;
  await expect(page.locator(".tile")).toHaveCount(48);
  expect(requests).toBe(initial + 1);
});
