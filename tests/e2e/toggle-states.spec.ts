import { test, expect, type Page } from "./fixtures";
import type { Locator } from "@playwright/test";
import { openItemEditor } from "./item-editor";

async function expectToggle(control: Locator, active: boolean) {
  await expect(control).toHaveAttribute("aria-pressed", String(active));
  await expect(control.locator(".toggle-indicator")).toBeVisible();
  const check = control.locator('.toggle-indicator [data-icon="check"]');
  if (active) await expect(check).toBeVisible();
  else await expect(check).toBeHidden();
  const bounds = (await control.boundingBox())!;
  expect(bounds.height).toBeGreaterThanOrEqual(44);
}

async function appearance(control: Locator) {
  return control.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      color: style.color,
      background: style.backgroundColor,
      border: style.borderBottomColor,
      shadow: style.boxShadow,
    };
  });
}

async function expectNoOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    width,
  );
  // Page width alone can miss a clipped indicator inside an individual button.
  for (const indicator of await page
    .locator(".toggle-indicator:visible")
    .all()) {
    const bounds = await indicator.boundingBox();
    const parent = await indicator.locator("..").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(parent!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      parent!.x + parent!.width,
    );
  }
}

for (const width of [320, 390, 1280]) {
  test(`Browse selections stay visible on toggle, hover and reload at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?province=ON");
    const period = page.getByRole("group", { name: "Flyer period" });
    await expectToggle(
      period.getByRole("button", { name: "Current flyers", exact: true }),
      true,
    );
    await expectToggle(
      period.getByRole("button", { name: "Previous flyers", exact: true }),
      false,
    );
    const categories = page.getByRole("navigation", { name: "Categories" });
    const all = categories.getByRole("button", { name: /^All/ });
    const produce = categories.getByRole("button", { name: /^Produce/ });
    await expectToggle(all, true);
    await expectToggle(produce, false);
    const inactive = await appearance(produce);
    await produce.focus();
    await produce.press("Space");
    await expectToggle(produce, true);
    await expectToggle(all, false);
    await expect.poll(() => appearance(produce)).not.toEqual(inactive);
    await produce.hover();
    await expectToggle(produce, true);
    await expectNoOverflow(page, width);

    const filters = page.getByRole("button", { name: /^Filters/ });
    if (width < 900) {
      await expect(filters).toHaveAttribute("aria-expanded", "false");
      await filters.click();
      await expect(filters).toHaveAttribute("aria-expanded", "true");
      await expect(filters).toHaveAttribute("aria-controls", "browse-filters");
    }
    const panel = page.locator("#browse-filters");
    const fresh = panel.getByRole("button", { name: /^Fresh\s/ });
    const store = panel.getByRole("button", { name: /^Fixture Store/ });
    for (const toggle of [store, fresh]) {
      await expectToggle(toggle, false);
      await toggle.click();
      await expectToggle(toggle, true);
    }
    await expectNoOverflow(page, width);
    await page.screenshot({
      path: `test-results/toggles-filters-${width}.png`,
    });
    if (width < 900) {
      await panel.getByRole("button", { name: "Close filters" }).click();
      await expect(filters).toHaveAttribute("aria-expanded", "false");
      await expect(filters).toBeFocused();
    }
    await page.reload();
    await expectToggle(produce, true);
    if (width < 900) await filters.click();
    await expectToggle(store, true);
    await expectToggle(fresh, true);
    await fresh.click();
    await expectToggle(fresh, false);
    await expect(page).not.toHaveURL(/storage=/);
    if (width < 900)
      await panel.getByRole("button", { name: "Close filters" }).click();
    await page.getByRole("combobox", { name: "Sort by" }).selectOption("unit");
    const units = page.getByRole("group", { name: "Unit to compare" });
    const kilograms = units.getByRole("button", {
      name: "per kg",
      exact: true,
    });
    const litres = units.getByRole("button", { name: "per L", exact: true });
    await expectToggle(kilograms, true);
    await litres.click();
    await expectToggle(litres, true);
    await expectToggle(kilograms, false);
    await expect(page).toHaveURL(/unit=per_100ml/);
    await expectNoOverflow(page, width);
  });

  test(`Watchlist, tabs and disclosures distinguish their states at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2?province=ON");
    const save = page.locator(".cart-toggle--labelled");
    await expect(save).toHaveAttribute("aria-pressed", "false");
    const before = await appearance(save);
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await expect(save).toHaveText("In your watchlist");
    await expect(save.locator('[data-icon="bookmarkAdded"]')).toBeVisible();
    // The labelled variant previously kept dark text on its dark selected fill.
    await expect(save).toHaveCSS("color", "rgb(255, 255, 255)");
    expect((await appearance(save)).background).not.toBe(before.background);
    await save.click();
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await expect(save).toHaveText("Add to watchlist");

    const overview = page.getByRole("tab", { name: "Overview", exact: true });
    const history = page.getByRole("tab", { name: "Change history" });
    await overview.focus();
    await overview.press("End");
    await expect(history).toBeFocused();
    await expect(history).toHaveAttribute("aria-selected", "true");
    expect((await appearance(history)).background).not.toBe(
      (await appearance(overview)).background,
    );
    await openItemEditor(page);
    const price = page.getByRole("tab", { name: "Price & size" });
    const category = page.getByRole("tab", { name: "Category", exact: true });
    await price.focus();
    await price.press("End");
    await expect(category).toBeFocused();
    await expect(category).toHaveAttribute("aria-selected", "true");
    expect((await appearance(category)).background).not.toBe(
      (await appearance(price)).background,
    );
    await openItemEditor(page, "Comparison");
    const sources = page.getByRole("group", { name: "Reference source" });
    const statscan = sources.getByRole("button", { name: "Statistics Canada" });
    const custom = sources.getByRole("button", { name: "Custom", exact: true });
    await expectToggle(statscan, true);
    await expectToggle(custom, false);
    await custom.click();
    await expectToggle(custom, true);
    await expectToggle(statscan, false);
    await statscan.click();
    await expectToggle(statscan, true);
    await expectNoOverflow(page, width);

    await page.goto("/plan");
    const disclosure = page.locator(".watch-new-group > summary");
    await expect(disclosure.locator(".disclosure-show")).toBeVisible();
    await disclosure.click();
    await expect(disclosure.locator(".disclosure-hide")).toBeVisible();
    await expect(disclosure.locator(".disclosure-show")).toBeHidden();
    await page.getByRole("textbox", { name: "New group name" }).fill("Weekly");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const group = page.getByRole("button", { name: "Weekly 0", exact: true });
    await expectToggle(group, true);
    const groupStyle = await appearance(group);
    await group.hover();
    expect(await appearance(group)).toEqual(groupStyle);
    await expect(disclosure.locator(".disclosure-show")).toBeVisible();
    await expectNoOverflow(page, width);
    await page.screenshot({
      path: `test-results/toggles-watchlist-${width}.png`,
    });
  });

  test(`Price units and inspected months have visible selection cues at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/trends?geography=6&product=21");
    const units = page.getByRole("group", { name: "Price display unit" });
    const published = units.getByRole("button", { name: "Published size" });
    const pounds = units.getByRole("button", { name: "per lb", exact: true });
    await expectToggle(published, true);
    await expectToggle(pounds, false);
    await pounds.click();
    await expectToggle(pounds, true);
    await expectToggle(published, false);
    await expect(page.locator(".trends-latest strong")).toHaveText(
      "$1.81 per lb",
    );
    const months = page.getByRole("group", { name: "Inspect month" });
    const january = months.getByRole("button", { name: /^January/ });
    const february = months.getByRole("button", { name: /^February/ });
    await january.click();
    await expectToggle(january, true);
    await february.focus();
    await february.press("Enter");
    await expectToggle(february, true);
    await expectToggle(january, false);
    await expectNoOverflow(page, width);
    await page.screenshot({ path: `test-results/toggles-trends-${width}.png` });
  });
}
