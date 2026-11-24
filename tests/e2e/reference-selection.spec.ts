import { test, expect } from "./fixtures";
import { openItemEditor } from "./item-editor";

for (const [label, unit] of [
  ["volume", "per_100ml"],
  ["count", "per_each"],
  ["unknown", null],
  ["missing value", "per_100g"],
] as const) {
  test(`selecting an incompatible ${label} reference saves once and survives reload`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let writes = 0;
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/user-data" &&
        request.method() === "PATCH"
      )
        writes++;
    });
    await page.route("**/api/items/2/benchmark?*", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("product") === "test-alternative")
        url.searchParams.set("product", "21");
      const response = await route.fetch({ url: url.toString() });
      const body = await response.json();
      const product = {
        product_id: "test-alternative",
        display_name: `Alternative ${label}`,
        original_label: `Alternative ${label}`,
        canonical_unit: unit,
        unit_quantity: 1,
        source_unit: unit === "per_100ml" ? "L" : "unit",
        category: "produce",
      };
      body.products.push(product);
      if (
        new URL(route.request().url()).searchParams.get("product") ===
        product.product_id
      ) {
        body.selected = product;
        body.observation = null;
        body.history = [];
        body.safeStoredQuantity = false;
      }
      await route.fulfill({ response, json: body });
    });
    await page.goto("/item/2?province=ON");
    await openItemEditor(page, "Comparison");
    await page
      .getByRole("button", { name: "Statistics Canada", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Search reference products" })
      .fill(`Alternative ${label}`);
    const before = writes;
    await page.getByRole("option", { name: `Alternative ${label}` }).click();
    const editor = page.locator("#edit-item");
    await expect(
      editor.getByLabel("Selected Statistics Canada reference", {
        exact: true,
      }),
    ).toContainText(`Alternative ${label}`);
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await expect(page.locator('.save-status[data-state="saved"]')).toHaveCount(
      1,
    );
    await expect(
      page.locator(".reference-quote > div:first-child dd:first-of-type"),
    ).toHaveText("$2.00");
    await expect(
      page.locator(".reference-quote > div:first-child"),
    ).not.toContainText("Unavailable");
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(writes - before).toBe(1);
    await page.reload();
    await openItemEditor(page, "Comparison");
    await expect(
      editor.getByLabel("Selected Statistics Canada reference", {
        exact: true,
      }),
    ).toContainText(`Alternative ${label}`);
    await page
      .getByRole("button", { name: "Statistics Canada", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Search reference products" }),
    ).toBeFocused();
    expect(errors).toEqual([]);
    expect(writes - before).toBe(1);
    await page
      .getByRole("combobox", { name: "Search reference products" })
      .fill("Apples");
    await page
      .getByRole("option")
      .filter({ hasText: "Apples" })
      .first()
      .click();
    await expect(
      editor.getByLabel("Selected Statistics Canada reference", {
        exact: true,
      }),
    ).toContainText("Apples");
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    expect(writes - before).toBe(2);
    expect(errors).toEqual([]);
  });
}
