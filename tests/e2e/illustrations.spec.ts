import { test, expect } from "./fixtures";
import { CATEGORIES } from "../../lib/categories";
import type { ItemsResponse } from "../../lib/types";

test.afterEach(async ({ page }) => {
  // Filter changes may leave intercepted requests finishing after assertions.
  await page.unrouteAll({ behavior: "wait" });
});

for (const width of [320, 390, 768, 1280]) {
  test(`category illustrations load locally and retain multi-select filters at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/items?*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as ItemsResponse;
      const example = body.items[0];
      await route.fulfill({
        response,
        json: {
          ...body,
          items: CATEGORIES.map((category, index) => ({
            ...example,
            item_id: 101 + index,
            name: `${category.label} sample`,
            category: category.key,
            image_url: null,
            cutout_image_url: null,
            benchmark: null,
            comparison_preview: null,
          })),
          total: CATEGORIES.length,
          facets: {
            ...body.facets,
            categories: CATEGORIES.map(({ key }) => ({ value: key, count: 1 })),
          },
          meta: { ...body.meta, totalPeriodItems: CATEGORIES.length },
        },
      });
    });
    await page.goto("/?period=current&food=0");
    await expect(page.locator("article.tile")).toHaveCount(17);
    await expect(page.locator(".rail .category-art")).toHaveCount(18);
    for (const [index, { key, label }] of CATEGORIES.entries()) {
      const button = page
        .getByRole("navigation", { name: "Categories" })
        .getByRole("button", { name: new RegExp(`^${label} `) });
      await button.scrollIntoViewIfNeeded();
      const art = button.locator("img");
      await expect(art).toHaveAttribute(
        "src",
        `/illustrations/categories/${key}.svg`,
      );
      await expect(art).toHaveAttribute("alt", "");
      await expect(art).toHaveAttribute("aria-hidden", "true");
      const badge = page.locator("article.tile .tag--category").nth(index);
      await expect(badge).toContainText(label);
      await expect(badge.locator(".category-art")).toHaveAttribute(
        "src",
        `/illustrations/categories/${key}.svg`,
      );
      await expect
        .poll(() =>
          art.evaluate(
            (node) =>
              (node as HTMLImageElement).complete &&
              (node as HTMLImageElement).naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
    const rail = page.getByRole("navigation", { name: "Categories" });
    const produce = rail.getByRole("button", { name: /^Produce / });
    await produce.click();
    const dairy = rail.getByRole("button", { name: /^Dairy and eggs / });
    await dairy.click();
    await expect(dairy).toHaveAttribute("aria-pressed", "true");
    expect(
      new URL(page.url()).searchParams.get("category")?.split(",").sort(),
    ).toEqual(["dairy_eggs", "produce"]);
    expect(new URL(page.url()).searchParams.get("food")).toBe("0");
    await produce.click();
    await expect(produce).toHaveAttribute("aria-pressed", "false");
    expect(new URL(page.url()).searchParams.get("category")).toBe("dairy_eggs");
    const selectedFilter = page.getByRole("button", {
      name: "Remove filter Dairy and eggs",
      exact: true,
    });
    await expect(selectedFilter.locator(".category-art")).toHaveAttribute(
      "src",
      "/illustrations/categories/dairy_eggs.svg",
    );
    await selectedFilter.click();
    await expect(page).not.toHaveURL(/category=/);
    await dairy.click();
    await expect(selectedFilter).toBeVisible();
    const browseUrl = page.url();
    await page
      .getByRole("link", { name: "Deal watchlist", exact: true })
      .click();
    await expect(page).toHaveURL(/\/plan$/);
    await page.goBack();
    await expect(page).toHaveURL(browseUrl);
    await expect(selectedFilter).toBeVisible();
    await expect(dairy).toHaveAttribute("aria-pressed", "true");
    const tile = page.locator("article.tile").first();
    await tile.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        tile
          .locator(".thumb__illustration")
          .evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
      )
      .toBe(true);
    const resources = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((entry) =>
          new URL(entry.name).pathname.startsWith("/illustrations/"),
        )
        .map((entry) => ({ name: entry.name })),
    );
    expect(resources.length).toBeGreaterThan(0);
    expect(
      resources.every(
        (resource) =>
          new URL(resource.name).origin === new URL(page.url()).origin,
      ),
    ).toBe(true);
    expect(
      new Set(
        resources
          .map((resource) => new URL(resource.name).pathname)
          .filter((path) => path.startsWith("/illustrations/categories/")),
      ).size,
    ).toBeLessThanOrEqual(18);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: `test-results/illustrated-categories-${width}.png`,
      animations: "disabled",
    });
  });
}

test("real flyer images remain preferred, failures use art, and a changed URL recovers", async ({
  page,
}) => {
  let photo = "/illustration-test/photo-a.svg";
  const fixture =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="#ddeee8"/><circle cx="60" cy="45" r="24" fill="#087f72"/></svg>';
  await page.route("**/illustration-test/*", (route) =>
    route.request().url().includes("missing")
      ? route.fulfill({ status: 404, body: "Missing fixture image" })
      : route.fulfill({ contentType: "image/svg+xml", body: fixture }),
  );
  await page.route("**/api/items?*", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as ItemsResponse;
    await route.fulfill({
      response,
      json: {
        ...body,
        items: [{ ...body.items[0], image_url: photo, cutout_image_url: null }],
        total: 1,
      },
    });
  });
  await page.goto("/?period=current");
  const media = page.locator("article.tile .tile__media").first();
  const image = media.locator("img.thumb");
  await expect(image).toHaveAttribute("src", photo);
  await expect
    .poll(() =>
      image.evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
    )
    .toBe(true);
  await expect(media.locator(".category-art")).toHaveCount(0);
  await expect(
    page.locator("article.tile .tag--category .category-art"),
  ).toHaveAttribute("src", "/illustrations/categories/produce.svg");
  const before = await media.boundingBox();
  photo = "/illustration-test/missing.svg";
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await expect(media.locator(".thumb--empty")).toBeVisible();
  await expect
    .poll(() =>
      media
        .locator(".category-art")
        .evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
    )
    .toBe(true);
  expect(await media.boundingBox()).toEqual(before);
  photo = "/illustration-test/photo-b.svg";
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await expect(image).toHaveAttribute("src", photo);
  await expect
    .poll(() =>
      image.evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
    )
    .toBe(true);
  await expect(media.locator(".category-art")).toHaveCount(0);
  expect(await media.boundingBox()).toEqual(before);
});

test("generic item art is labelled as unavailable, and unknown categories stay neutral", async ({
  page,
}) => {
  await page.goto("/item/2");
  await expect(
    page.getByRole("img", {
      name: /Product image unavailable for Apples 1 kg/,
    }),
  ).toBeVisible();
  await expect(page.locator(".detail__media")).toContainText(
    "Product image unavailable",
  );
  await page.route("**/api/items?*", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as ItemsResponse;
    await route.fulfill({
      response,
      json: {
        ...body,
        items: [
          {
            ...body.items[0],
            category: "__proto__",
            image_url: null,
            cutout_image_url: null,
          },
        ],
        total: 1,
      },
    });
  });
  await page.goto("/?period=current");
  await expect(
    page.locator("article.tile .category-art").first(),
  ).toHaveAttribute("src", "/illustrations/categories/uncategorized.svg");
});

for (const width of [320, 390, 1280]) {
  test(`illustrated empty states keep their distinct next actions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/plan");
    await expect(page.locator(".cart-empty .scene-art")).toHaveAttribute(
      "src",
      "/illustrations/scenes/watchlist.svg",
    );
    await expect(
      page.getByRole("link", { name: "Browse flyers", exact: true }),
    ).toBeVisible();
    await page.goto("/?q=no-such-product&category=produce");
    const empty = page.locator(".state--illustrated");
    await expect(empty.locator(".scene-art")).toHaveAttribute(
      "src",
      "/illustrations/scenes/search.svg",
    );
    await expect(
      empty.getByRole("button", { name: "Reset filters", exact: true }),
    ).toBeVisible();
    await page.route("**/api/items?*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as ItemsResponse;
      await route.fulfill({
        response,
        json: {
          ...body,
          items: [],
          total: 0,
          meta: { ...body.meta, totalPeriodItems: 0 },
        },
      });
    });
    await page.goto("/?period=current");
    await expect(empty.locator(".scene-art")).toHaveAttribute(
      "src",
      "/illustrations/scenes/flyers.svg",
    );
    await expect(
      empty.getByRole("link", { name: "Update flyers", exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        empty
          .locator(".scene-art")
          .evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
      )
      .toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/illustrated-empty-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  });
}
