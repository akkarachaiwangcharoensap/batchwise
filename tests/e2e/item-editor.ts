import type { Page } from "@playwright/test";

export async function openItemEditor(page: Page) {
  const editor = page.locator("#edit-item");
  if ((await editor.getAttribute("open")) === null)
    await editor.locator(":scope > summary").click();
}
