import { test, expect } from "./fixtures";

test("item edit controls fill their columns across screen sizes", async ({
  page,
}) => {
  await page.goto("/item/2?province=ON#edit-item");
  const editor = page.locator("#edit-item");
  const matchingWidth = async (
    field: ReturnType<typeof page.getByRole>,
    width: number,
  ) => {
    await expect(field).toBeVisible();
    const box = await field.boundingBox();
    expect(Math.abs(box!.width - width)).toBeLessThan(2);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  };

  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await editor
      .getByRole("tab", { name: "Price & size", exact: true })
      .click();
    const details = editor.getByRole("region", {
      name: "Flyer details",
    });
    const columnWidth = (await details.boundingBox())!.width;
    for (const name of ["Product name", "Description", "Flyer quantity"])
      await matchingWidth(
        details.getByRole("textbox", { name, exact: true }),
        columnWidth,
      );
    await matchingWidth(
      details.getByRole("spinbutton", { name: "Flyer price ($)", exact: true }),
      columnWidth,
    );
    await matchingWidth(
      details.getByRole("combobox", {
        name: "Quantity applies to",
        exact: true,
      }),
      columnWidth,
    );

    await editor.getByRole("tab", { name: "Comparison", exact: true }).click();
    const comparison = editor.getByRole("tabpanel", {
      name: "Comparison",
      exact: true,
    });
    const comparisonWidth = (await comparison.boundingBox())!.width;
    await matchingWidth(
      comparison.getByRole("combobox", {
        name: "Reference province",
        exact: true,
      }),
      comparisonWidth,
    );
    await matchingWidth(
      comparison.getByRole("combobox", {
        name: "Product relationship",
        exact: true,
      }),
      comparisonWidth,
    );

    await editor.getByRole("tab", { name: "Category", exact: true }).click();
    const category = editor.getByRole("tabpanel", {
      name: "Category",
      exact: true,
    });
    const categoryWidth = (await category.boundingBox())!.width;
    await matchingWidth(
      category.locator(".category-editor__selection"),
      categoryWidth,
    );
    // The selected illustration occupies 40px, plus its 8px gap to the select.
    await matchingWidth(
      category.getByRole("combobox", { name: "Category", exact: true }),
      categoryWidth - 48,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
});

for (const width of [390, 1280]) {
  test(`editor links reveal the form and stay in sync with item tabs at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2?province=ON&tab=history#edit-item");
    const editor = page.locator("#edit-item");
    const size = editor.getByRole("tab", { name: "Price & size", exact: true });
    const overview = page.getByRole("tab", { name: "Overview", exact: true });
    const description = editor.getByRole("textbox", {
      name: "Description",
      exact: true,
    });
    await expect(overview).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/\?province=ON#edit-item$/);
    await expect(size).toBeFocused();
    await expect(size).toBeInViewport();
    await description.fill("Keep my unsaved draft");

    await page.getByRole("tab", { name: "AI analysis", exact: true }).click();
    await expect(page).toHaveURL(/province=ON&tab=analysis$/);
    await overview.click();
    await expect(editor).not.toBeVisible();
    await expect(page).toHaveURL(/province=ON$/);
    await page.getByRole("link", { name: "Edit item", exact: true }).click();
    await expect(description).toHaveValue("Keep my unsaved draft");
    await editor
      .getByRole("button", { name: "Close editor", exact: true })
      .click();

    const reference = editor.getByRole("tab", {
      name: "Comparison",
      exact: true,
    });
    await page
      .getByRole("link", { name: /^(Change|Choose) reference$/ })
      .click();
    await expect(page).toHaveURL(/province=ON#edit-reference$/);
    await expect(reference).toBeFocused();
    await page.reload();
    await expect(reference).toBeFocused();
    await expect(reference).toBeInViewport();
    await expect(reference).toHaveAttribute("aria-selected", "true");
  });
}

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
      "$2.00 less (calculated)",
    );
    await expect(history).not.toBeVisible();
    await expect(about).not.toHaveAttribute("open", "");
    await page.getByText("View monthly price history", { exact: true }).click();
    await expect(history).toBeVisible();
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
      editor.getByRole("textbox", { name: "Flyer quantity", exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByText("Comparison quantity", { exact: true }),
    ).not.toBeVisible();
    await expect(
      editor.getByRole("combobox", { name: "Category", exact: true }),
    ).not.toBeVisible();
    await expect(
      editor.getByLabel("Reference province", { exact: true }),
    ).not.toBeVisible();
    await expect(
      editor.locator("h3 span").filter({ hasText: "Personal" }),
    ).toHaveCount(0);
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
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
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
