import { test, expect } from "./fixtures";
import { openItemEditor } from "./item-editor";

test("item help supports hover, click and Escape, and controls respect reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  await expect(page.locator(".tile").first()).toBeVisible();
  await expect(page.locator(".tile .info-tip")).toHaveCount(0);
  await page.goto("/item/344?province=ON");
  await expect(page.locator(".detail > .nav__back")).toHaveText("Browse");
  await expect(page.locator(".tags").first()).not.toContainText("assumed");
  const help = page.getByRole("button", {
    name: "About freshness",
    exact: true,
  });
  await help.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "The flyer does not state it",
  );
  await help.click();
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("tooltip")).toHaveCSS("text-align", "left");
    await expect
      .poll(async () => {
        const bounds = await page.getByRole("tooltip").boundingBox();
        return !!bounds && bounds.x >= 0 && bounds.x + bounds.width <= width;
      })
      .toBe(true);
  }
  await help.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await openItemEditor(page);
  await expect(page.getByLabel("Store", { exact: true })).toHaveValue(
    "Fixture Store",
  );
  await expect(page.getByLabel("Store", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await expect(page.getByLabel("Brand", { exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    ),
  ).toBe("auto");
  const select = page.getByLabel("Quantity applies to", { exact: true });
  await select.focus();
  const styles = await select.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      border: style.borderTopWidth,
      caret: style.backgroundImage,
      padding: parseFloat(style.paddingRight),
      outline: parseFloat(style.outlineOffset),
    };
  });
  expect(styles.border).toBe("1px");
  expect(styles.caret).toContain("svg");
  expect(styles.padding).toBeLessThanOrEqual(32);
  expect(styles.outline).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("reference removal and product edits reach a separate browser", async ({
  page,
  browser,
}) => {
  test.slow();
  const id = 343;
  await page.goto(`/item/${id}?province=ON`);
  const remove = page.getByRole("button", {
    name: "Remove reference",
    exact: true,
  });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(
    page.getByRole("link", { name: "Choose reference", exact: true }),
  ).toBeVisible();
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible();
  const other = await browser.newContext();
  try {
    const reader = await other.newPage();
    await reader.goto(`/item/${id}?province=ON`);
    await expect(
      reader.getByRole("link", { name: "Choose reference", exact: true }),
    ).toBeVisible();
    await openItemEditor(page);
    await page
      .getByLabel("Product name", { exact: true })
      .fill("Shared flyer product correction");
    await page.getByLabel("Flyer quantity", { exact: true }).fill("500 g");
    await page
      .getByRole("button", { name: "Save product details", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Shared flyer product correction",
        exact: true,
      }),
    ).toBeVisible();
    await reader.reload();
    await expect(
      reader.getByRole("heading", {
        name: "Shared flyer product correction",
        exact: true,
      }),
    ).toBeVisible();
    const results = await (
      await reader.request.get(
        "/api/items?q=Shared%20flyer%20product%20correction",
      )
    ).json();
    expect(
      results.items.map((item: { item_id: number }) => item.item_id),
    ).toContain(id);
    await openItemEditor(page);
    await page
      .getByRole("button", { name: "Restore suggested details", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Apples 1 kg", exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});
