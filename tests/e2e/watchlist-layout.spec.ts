import { test, expect } from "./fixtures";
import { editSavedPlan, savedPlan } from "./personal-data";

for (const width of [320, 1280]) {
  test(`clear all lists confirms, includes every group and persists at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2");
    await page
      .getByRole("button", {
        name: "Add Apples 1 kg to watchlist",
        exact: true,
      })
      .click();
    await page.goto("/plan");
    await editSavedPlan(page, (plan) => {
      const entry = plan.lists[0].entries[0];
      plan.lists[0].entries.push({
        ...entry,
        id: "bread",
        name: "Bread",
        query: "Bread",
        deal: null,
      });
      plan.lists.push(
        {
          id: "pantry",
          name: "Pantry",
          shoppingDay: "2026-12-20",
          entries: [
            {
              ...entry,
              id: "rice",
              name: "Rice",
              query: "Rice",
              checked: true,
              deal: null,
            },
          ],
        },
        { id: "empty", name: "Next week", shoppingDay: "", entries: [] },
      );
      plan.watches.push({
        id: "watch-rice",
        query: "Rice",
        kind: "product",
        store: "",
        unit: "kg",
        target: 3,
        percentOff: null,
        group: "",
        paused: false,
        snoozeUntil: "",
      });
    });
    await page
      .getByRole("button", { name: "Remove Bread", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Next week 0", exact: true })
      .click();
    const clear = page.getByRole("button", {
      name: "Clear all lists",
      exact: true,
    });
    await expect(clear).toBeEnabled();
    const before = await savedPlan(page);
    let prompt = "";
    page.once("dialog", async (dialog) => {
      prompt = dialog.message();
      await dialog.dismiss();
    });
    await clear.click();
    expect(prompt).toContain(
      "Remove all 2 groceries across every group, including checked-off items",
    );
    expect(prompt).toContain("group names will be kept");
    expect(prompt).toContain("cannot be undone");
    expect(await savedPlan(page)).toEqual(before);
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await clear.click();
    await expect(clear).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".watch-feedback")).toHaveText(
      "All grocery lists cleared. Your groups are ready to reuse.",
    );
    const expected = {
      ...before,
      lists: before.lists.map((group) => ({ ...group, entries: [] })),
    };
    await expect.poll(() => savedPlan(page)).toEqual(expected);
    await page.reload();
    await expect(clear).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Next week 0", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: "Weekly groceries 0", exact: true })
      .click();
    await expect(page.locator(".watch-row")).toHaveCount(0);
    await page.getByRole("button", { name: "Pantry 0", exact: true }).click();
    await expect(page.locator(".watch-row")).toHaveCount(0);
  });
}

for (const width of [320, 390, 768, 1280]) {
  test(`watchlist progress and item controls at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2");
    await page
      .getByRole("button", {
        name: "Add Apples 1 kg to watchlist",
        exact: true,
      })
      .click();
    await page.getByRole("link", { name: /Deal watchlist/ }).click();
    const add = page.getByRole("combobox", {
      name: "Add a grocery",
      exact: true,
    });
    await add.fill("Oats for breakfast and baking");
    await add.press("Enter");
    const rows = page.locator(".watch-row");
    await expect(rows).toHaveCount(2);
    await expect(page.locator(".watch-status.is-active")).toBeVisible();
    const progress = page.getByRole("progressbar", {
      name: "Shopping progress for Weekly groceries",
    });
    await expect(progress).toHaveAttribute("value", "0");
    await expect(progress).toHaveAttribute("max", "2");
    await expect(rows.first().locator(".watch-thumb")).toBeVisible();
    await page
      .getByRole("checkbox", {
        name: "Mark Oats for breakfast and baking as purchased",
        exact: true,
      })
      .check();
    await expect(progress).toHaveAttribute("value", "1");
    await page
      .getByRole("checkbox", {
        name: "Mark Apples 1 kg as purchased",
        exact: true,
      })
      .click();
    await expect(progress).toHaveAttribute("value", "2");
    await expect(rows).toHaveCount(2);
    await page
      .getByRole("checkbox", {
        name: "Mark Apples 1 kg as needed",
        exact: true,
      })
      .uncheck();
    await page.locator(".watch-new-group > summary").click();
    await page
      .getByRole("textbox", { name: "New group name", exact: true })
      .fill("Pantry");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "No groceries in this group yet",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Weekly groceries 2", exact: true })
      .click();
    await expect(rows).toHaveCount(2);
    const controls = rows.first().locator(".watch-item-controls");
    const sizes = await rows.evaluateAll((items) =>
      items.map((item) => Math.round(item.getBoundingClientRect().height)),
    );
    console.log(`Watchlist cards at ${width}px: ${sizes.join(", ")}px`);
    await expect(
      page.getByRole("group", { name: "Show groceries" }),
    ).toHaveCount(0);
    for (const control of await controls.locator("input, select").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({
      path: `test-results/watchlist-revised-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await page.reload();
    await expect(rows).toHaveCount(2);
    await expect(progress).toHaveAttribute("value", "1");
    await expect(
      page.getByRole("checkbox", {
        name: "Mark Oats for breakfast and baking as needed",
        exact: true,
      }),
    ).toBeChecked();
  });
}

test("adding groceries keeps all items visible and group changes clear the draft", async ({
  page,
}) => {
  await page.goto("/plan");
  const add = page.getByRole("combobox", {
    name: "Add a grocery",
    exact: true,
  });
  await add.fill("Rice");
  await add.press("Enter");
  await add.fill("Milk");
  await add.press("Enter");
  await expect(page.locator(".watch-row")).toHaveCount(2);
  await page.locator(".watch-new-group > summary").click();
  await page
    .getByRole("textbox", { name: "New group name", exact: true })
    .fill("Pantry");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await add.fill("Unsaved draft");
  await add.press("Escape");
  await page
    .getByRole("button", { name: "Weekly groceries 2", exact: true })
    .click();
  await expect(add).toHaveValue("");
});

for (const width of [320, 1280]) {
  test(`group deletion confirms the destination and supports cancel at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/plan");
    const add = page.getByRole("combobox", {
      name: "Add a grocery",
      exact: true,
    });
    await add.fill("Apples");
    await add.press("Enter");
    await page.locator(".watch-new-group > summary").click();
    await page
      .getByRole("textbox", { name: "New group name", exact: true })
      .fill("Pantry");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await add.fill("Rice");
    await add.press("Enter");
    await page
      .getByRole("checkbox", { name: "Mark Rice as purchased", exact: true })
      .check();
    await page.locator(".watch-manage > summary").click();
    const remove = page.getByRole("button", {
      name: "Delete group, keep items",
      exact: true,
    });
    let prompt = "";
    page.once("dialog", async (dialog) => {
      prompt = dialog.message();
      await dialog.dismiss();
    });
    await remove.click();
    expect(prompt).toContain("Delete “Pantry”?");
    expect(prompt).toContain("1 item will move to “Weekly groceries”");
    await expect(
      page.getByRole("button", { name: "Pantry 1", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".watch-row")).toHaveCount(1);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Pantry 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.locator(".watch-manage > summary").click();
    page.once("dialog", (dialog) => dialog.accept());
    await remove.click();
    await expect(
      page.getByRole("button", { name: "Pantry 1", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".watch-row")).toHaveCount(2);
    await expect(
      page.getByRole("checkbox", { name: "Mark Rice as needed", exact: true }),
    ).toBeChecked();
    await page.locator(".watch-manage > summary").click();
    await expect(remove).toBeDisabled();
    await page.reload();
    await expect(page.locator(".watch-row")).toHaveCount(2);
  });
}
