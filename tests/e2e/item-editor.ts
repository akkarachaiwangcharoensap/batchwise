import type { Page } from "@playwright/test";

export async function openItemEditor(page: Page, tab = "Price & size") {
  const editor = page.locator("#edit-item");
  if ((await editor.getAttribute("open")) === null)
    await page.getByRole("link", { name: "Edit item", exact: true }).click();
  await editor.getByRole("tab", { name: tab, exact: true }).click();
}
