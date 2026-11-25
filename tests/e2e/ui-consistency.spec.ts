import { test, expect } from "./fixtures";

test.use({ hasTouch: true });

for (const width of [320, 390, 768, 1280]) {
  test(`shared controls render local icons with readable names at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/settings",
      "/personal-data",
      "/references",
      "/trends",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      const icon = page.locator("main .ui-icon").first();
      await expect(icon).toBeVisible();
      const rendered = await icon.evaluate((element) => {
        const style = getComputedStyle(element);
        const family = style.fontFamily.replaceAll('"', "");
        return {
          loaded: [...document.fonts].some(
            (face) =>
              face.family.replaceAll('"', "") === family &&
              face.status === "loaded",
          ),
          content: getComputedStyle(element, "::before").content,
          externalFont: performance
            .getEntriesByType("resource")
            .some((entry) => {
              const url = new URL(entry.name);
              return (
                /\.(?:woff2?|ttf)(?:\?|$)/.test(url.pathname) &&
                url.origin !== location.origin
              );
            }),
        };
      });
      expect(rendered.loaded).toBe(true);
      expect(rendered.content).not.toBe("none");
      expect(rendered.externalFont).toBe(false);
      await expect(
        page.locator('.ui-icon:not([aria-hidden="true"])'),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    }

    await page.goto("/settings");
    const save = page.getByRole("button", {
      name: "Save location",
      exact: true,
    });
    await expect(save).toBeVisible();
    expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const search = page.getByRole("combobox", {
      name: "Search products",
      exact: true,
    });
    await expect(search).toBeVisible();
    const spacing = await search.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const icon = element
        .parentElement!.querySelector(".ui-icon")!
        .getBoundingClientRect();
      return (
        bounds.left +
        parseFloat(getComputedStyle(element).paddingLeft) -
        icon.right
      );
    });
    expect(spacing).toBeGreaterThanOrEqual(4);
    await page.screenshot({
      path: `test-results/shared-controls-${width}.png`,
      fullPage: true,
    });

    await page.goto("/item/344?province=ON");
    const help = page.getByRole("button", {
      name: "About freshness",
      exact: true,
    });
    await expect(help).toBeVisible();
    const target = (await help.boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await help.tap();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await help.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
  });
}
