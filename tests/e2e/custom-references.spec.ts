import { test, expect } from "@playwright/test";
import { openItemEditor } from "./item-editor";

test("Custom dropdown supports filtering, Enter selection and Escape without closing the editor", async ({
  page,
}) => {
  await page.goto("/references");
  for (const name of ["Blueberries", "Raspberries"]) {
    await page
      .getByRole("button", { name: "Add custom reference", exact: true })
      .click();
    await page.getByLabel("Reference name", { exact: true }).fill(name);
    await page.getByLabel("Average price (CAD)", { exact: true }).fill("6");
    await page
      .getByRole("button", { name: "Save custom reference", exact: true })
      .click();
    await expect(page.locator(".user-data-status")).toHaveCount(0);
  }
  await page.goto("/item/2");
  await openItemEditor(page, "Comparison");
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  const input = page.getByRole("combobox", {
    name: "Search custom references",
  });
  await expect(input).toBeFocused();
  await input.fill("Blue");
  await expect(
    page
      .getByRole("listbox", { name: "Custom reference products" })
      .getByRole("option"),
  ).toHaveCount(1);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(page.locator(".reference-series")).toContainText("Custom");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await input.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#edit-item")).toHaveAttribute("open", "");
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByLabel("Selected custom reference", { exact: true }).last(),
  ).toContainText("Blueberries");
});

for (const width of [390, 1280]) {
  test(`dedicated library and visible source picker at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/settings");
    await page
      .getByRole("link", { name: "Manage custom references", exact: true })
      .click();
    await expect(page).toHaveURL(/\/references$/);
    await expect(
      page.getByRole("heading", { name: "Custom references", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Add custom reference", exact: true })
      .click();
    await expect(
      page.getByLabel("Reference name", { exact: true }),
    ).toBeFocused();
    await page
      .getByLabel("Reference name", { exact: true })
      .fill("Berry estimate");
    await page.getByLabel("Average price (CAD)", { exact: true }).fill("10");
    await page
      .getByRole("button", { name: "Save custom reference", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Edit Berry estimate", exact: true }),
    ).toHaveText("Edit");
    await expect(
      page.getByRole("button", { name: "Delete Berry estimate", exact: true }),
    ).toHaveText("Delete");
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    await page.screenshot({
      path: `/tmp/reference-library-${width}.png`,
      fullPage: true,
    });
    await page.goto("/item/2");
    const toolbar = page.getByRole("group", {
      name: "Reference actions",
      exact: true,
    });
    await toolbar
      .getByRole("link", { name: "Change reference", exact: true })
      .click();
    const source = page.getByRole("group", {
      name: "Reference source",
      exact: true,
    });
    await expect(
      source.getByRole("button", { name: "Custom", exact: true }),
    ).toBeVisible();
    await source.getByRole("button", { name: "Custom", exact: true }).click();
    await page.getByRole("option", { name: /Berry estimate.*10/ }).click();
    await expect(page.locator(".price-context-card").last()).toContainText(
      "$10.00",
    );
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    await source
      .getByRole("button", { name: "Statistics Canada", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Search reference products" }),
    ).toBeVisible();
    await expect(page.locator(".price-context-card").last()).toContainText(
      "Custom",
    );
    await source.getByRole("button", { name: "Custom", exact: true }).click();
    await expect(
      page.getByRole("option", { name: /Berry estimate.*Selected/ }),
    ).toBeVisible();
    expect(
      await page
        .getByRole("link", { name: "Change reference", exact: true })
        .count(),
    ).toBe(1);
    expect(
      await page
        .getByRole("button", { name: "Remove reference", exact: true })
        .count(),
    ).toBe(1);
    const a = await toolbar.getByRole("link").boundingBox(),
      b = await toolbar.getByRole("button").boundingBox();
    expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
    expect(a!.width).toBeLessThan(200);
    await page.screenshot({
      path: `/tmp/reference-picker-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Manage custom references", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Edit Berry estimate", exact: true })
      .click();
    await page.getByLabel("Average price (CAD)", { exact: true }).fill("12");
    await page
      .getByRole("button", { name: "Save custom reference", exact: true })
      .click();
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    await page.getByRole("link", { name: "Back to product" }).click();
    await expect(
      page.getByRole("tab", { name: "Comparison", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".price-context-card").last()).toContainText(
      "$12.00",
    );
    await toolbar
      .getByRole("button", { name: "Remove reference", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "No comparable reference selected" }),
    ).toBeVisible();
    await expect(page.locator(".user-data-status")).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "No comparable reference selected" }),
    ).toBeVisible();
    await page.goto("/references");
    await page
      .getByRole("button", { name: "Delete Berry estimate", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete reference", exact: true })
      .click();
    await expect(
      page.getByText("No custom references yet.", { exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("custom source empty state links to management and source failure does not block removal", async ({
  page,
}) => {
  await page.goto("/item/2");
  await openItemEditor(page, "Comparison");
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Create a custom reference" }),
  ).toBeVisible();
  await page.route("**/api/items/*/benchmark?*", (route) =>
    route.fulfill({ status: 503, json: { error: "Source unavailable" } }),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Remove reference", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "No comparable reference selected" }),
  ).toBeVisible();
});
