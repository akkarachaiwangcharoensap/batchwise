import type { Page } from "@playwright/test";

export async function openItemEditor(page: Page, tab = "Price & size") {
  const overview = page.getByRole("tab", { name: "Overview", exact: true });
  if ((await overview.getAttribute("aria-selected")) !== "true")
    await overview.click();
  const editor = page.locator("#edit-item");
  if ((await editor.getAttribute("open")) === null)
    await page.getByRole("link", { name: "Edit item", exact: true }).click();
  await editor.getByRole("tab", { name: tab, exact: true }).click();
}

export async function openComparisonQuantity(page: Page) {
  await openItemEditor(page, "Comparison");
  const disclosure = page.locator("#edit-item .quantity-adjustment");
  if ((await disclosure.getAttribute("open")) === null)
    await disclosure.locator("summary").click();
}
