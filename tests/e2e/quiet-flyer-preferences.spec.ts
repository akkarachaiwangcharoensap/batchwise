import { test, expect } from "./fixtures";

test("flyer preferences and watchlist changes confirm with icons without a banner", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".tile")).toHaveCount(48);
  await page.evaluate(() => {
    const messages: string[] = [];
    Object.assign(window, { saveMessages: messages });
    new MutationObserver(() => {
      const text = document.querySelector(".user-save-status")?.textContent;
      if (text) messages.push(text);
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  for (const [label, period] of [
    ["Previous flyers", "past"],
    ["Current flyers", "current"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect
      .poll(async () => {
        const data = await (await page.request.get("/api/user-data")).json();
        const record = data.records.find(
          (row: { key: string }) => row.key === "flyer:filters:v1",
        );
        return (
          new URLSearchParams(record?.value ?? "").get("period") ?? "current"
        );
      })
      .toBe(period);
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await expect(page.locator(".user-save-status")).toHaveCount(0);
  }
  expect(
    await page.evaluate(
      () => (window as unknown as { saveMessages: string[] }).saveMessages,
    ),
  ).toEqual([]);
  await expect(page.locator(".tile")).toHaveCount(48);
  await page
    .locator(".tile")
    .first()
    .getByRole("button", { name: /Add .* to watchlist/ })
    .click();
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible();
  await expect(page.getByText("Saved.", { exact: true })).toHaveCount(0);
});
