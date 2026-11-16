import { test, expect } from "@playwright/test";
for (const width of [390, 1280]) {
  test(`savings and monthly history stay visible with a focused inline editor at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2?province=ON");
    const editor = page.locator("#edit-item");
    const history = page.getByRole("group", {
      name: "Interactive monthly price chart",
      exact: true,
    });
    const about = page
      .getByText("About this reference & calculation", { exact: true })
      .locator("..");
    await expect(editor).toHaveCount(1);
    await expect(editor).not.toBeVisible();
    await expect(page.locator(".reference-difference")).toContainText(
      "50.0% below average",
    );
    await expect(page.locator(".reference-difference")).toContainText(
      "$2.00 per kg less (calculated)",
    );
    await expect(history).toBeVisible();
    await expect(about).not.toHaveAttribute("open", "");
    await expect(
      page.getByText("View monthly price history", { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `test-results/item-detail-${width}.png`,
      fullPage: true,
    });

    const trigger = page.getByRole("link", { name: "Edit item", exact: true });
    await trigger.click();
    await expect(editor).toHaveAttribute("open", "");
    const priceTab = editor.getByRole("tab", {
      name: "Price & size",
      exact: true,
    });
    await expect(priceTab).toBeFocused();
    await expect(
      editor.getByLabel("Flyer price ($)", { exact: true }),
    ).toBeEnabled();
    await expect(
      editor.getByRole("radio", { name: /For the whole package/ }),
    ).toBeVisible();
    await expect(
      editor.getByRole("combobox", { name: "Category", exact: true }),
    ).not.toBeVisible();
    await expect(
      editor.getByLabel("Reference province", { exact: true }),
    ).not.toBeVisible();
    await expect(editor).toContainText("Shared");
    await expect(editor).toContainText("Personal");
    await priceTab.press("ArrowRight");
    const referenceTab = editor.getByRole("tab", {
      name: "Comparison",
      exact: true,
    });
    await expect(referenceTab).toBeFocused();
    await expect(referenceTab).toHaveAttribute("aria-selected", "true");
    const selectedReference = editor.getByLabel(
      "Selected Statistics Canada reference",
      { exact: true },
    );
    await expect(selectedReference).toContainText("Apples");
    await expect(selectedReference).toContainText("Ontario");
    await expect(selectedReference).toContainText("Published unit");
    await expect(selectedReference).toContainText("Reference month");
    await expect(selectedReference).toContainText("$4.00");
    await expect(
      editor.getByRole("button", { name: "Save price", exact: true }),
    ).toHaveCount(0);
    await expect(
      editor.getByLabel("Reference province", { exact: true }),
    ).toBeVisible();
    await editor
      .getByRole("button", { name: "Statistics Canada", exact: true })
      .click();
    const search = editor.getByRole("combobox", {
      name: "Search reference products",
    });
    await expect(search).toBeFocused();
    await search.press("Escape");
    await expect(search).toBeVisible();
    await expect(
      editor.getByRole("button", { name: "Statistics Canada", exact: true }),
    ).toBeFocused();
    await expect(editor).toHaveAttribute("open", "");
    await referenceTab.focus();
    await referenceTab.press("ArrowRight");
    await expect(
      editor.getByRole("combobox", { name: "Category", exact: true }),
    ).toBeEnabled();
    await expect(
      editor.getByLabel("Flyer price ($)", { exact: true }),
    ).not.toBeVisible();
    await page.screenshot({
      path: `test-results/item-editor-${width}.png`,
      fullPage: true,
    });
    await editor
      .getByRole("button", { name: "Close editor", exact: true })
      .click();
    await expect(trigger).toBeFocused();
    await expect(editor).not.toBeVisible();
    await expect(page).toHaveURL(/province=ON$/);
    await expect(history).toBeVisible();
    await trigger.click();
    await editor
      .getByRole("tab", { name: "Category", exact: true })
      .press("Escape");
    await expect(trigger).toBeFocused();
    await expect(editor).not.toBeVisible();
    await trigger.click();
    await page.reload();
    await expect(editor).toHaveAttribute("open", "");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}

test("editing keeps the browse back-navigation destination", async ({
  page,
}) => {
  await page.goto("/?q=Apples");
  await page.locator(".tile__name a").first().click();
  await page.getByRole("link", { name: "Edit item", exact: true }).click();
  await page.getByRole("button", { name: "Close editor", exact: true }).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/\?q=Apples$/);
});

test("an unlinked item opens comparison editing directly and returns focus", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page.getByRole("link", { name: "Edit item", exact: true }).click();
  const editor = page.locator("#edit-item");
  await editor.getByRole("tab", { name: "Comparison", exact: true }).click();
  await editor
    .getByRole("button", { name: "Statistics Canada", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Remove reference",
      exact: true,
    })
    .click();
  await expect(editor).toContainText("Reference cleared.");
  await editor
    .getByRole("button", { name: "Close editor", exact: true })
    .click();
  const choose = page.getByRole("link", {
    name: "Choose reference",
    exact: true,
  });
  await choose.click();
  await expect(
    editor.getByRole("tab", { name: "Comparison", exact: true }),
  ).toBeFocused();
  await expect(
    editor.getByRole("button", { name: "Statistics Canada", exact: true }),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: "Close editor", exact: true })
    .click();
  await expect(choose).toBeFocused();
});
