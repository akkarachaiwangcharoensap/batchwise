import { test, expect } from "@playwright/test";
for (const width of [390, 1280]) {
  test(`all product fields share one edit panel at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2");
    const editor = page.locator("#edit-item");
    await expect(editor).toHaveCount(1);
    await expect(editor).not.toHaveAttribute("open", "");
    await page.getByRole("link", { name: "Edit item", exact: true }).click();
    await expect(editor).toHaveAttribute("open", "");
    await expect(
      editor.getByLabel("Flyer price ($)", { exact: true }),
    ).toBeEnabled();
    await expect(editor.getByLabel("Category", { exact: true })).toBeEnabled();
    await expect(
      editor.getByRole("radio", { name: /For the whole package/ }),
    ).toBeVisible();
    await expect(
      editor.getByLabel("Reference province", { exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByRole("button", { name: "Change reference", exact: true }),
    ).toBeVisible();
    await expect(editor).toContainText("Shared");
    await expect(editor).toContainText("On this device");
    await expect(
      page.getByText("Correct flyer price", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText("Edit flyer price details", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByText("Product labels & source details", { exact: true })
      .click();
    await expect(page.locator(".facts")).toBeVisible();
    expect(await page.locator(".facts").getByRole("combobox").count()).toBe(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/item-editor-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.reload();
    await expect(editor).toHaveAttribute("open", "");
  });
}
