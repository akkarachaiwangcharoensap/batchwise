import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

const logoUrl = "https://logos.example.test/fixture.svg";
const fixtureLogo =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#087f72"/><text x="16" y="22" text-anchor="middle" fill="white" font-size="18">F</text></svg>';

for (const width of [320, 390, 1280]) {
  test(`Browse store logos, visual filters and help preserve state at ${width}px`, async ({
    page,
  }) => {
    const db = new Database("/tmp/flyer-web-e2e/flyers.db");
    const original = db
      .prepare("SELECT logo_url FROM merchants WHERE name='Fixture Store'")
      .get() as { logo_url: string | null };
    db.prepare(
      "UPDATE merchants SET logo_url=? WHERE name='Fixture Store'",
    ).run(logoUrl);
    try {
      await page.route(logoUrl, (route) =>
        route.fulfill({ contentType: "image/svg+xml", body: fixtureLogo }),
      );
      await page.setViewportSize({ width, height: 900 });
      const response = await page.request.get("/api/items?limit=1");
      expect(
        (await response.json()).facets.merchants.find(
          (store: { value: string }) => store.value === "Fixture Store",
        ),
      ).toMatchObject({ logoUrl });
      await page.goto("/?q=Apples&province=ON&sort=price");
      await expect(page.locator(".tile")).toHaveCount(48);
      if (width < 900)
        await page.getByRole("button", { name: /^Filters/ }).click();
      const panel = page.locator(".side");
      const store = panel.getByRole("button", { name: /^Fixture Store/ });
      await expect(store.locator("img")).toHaveAttribute("src", logoUrl);
      await expect
        .poll(() =>
          store
            .locator("img")
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      await store.click();
      await expect(store).toHaveAttribute("aria-pressed", "true");
      await expect(page).toHaveURL(/merchant=Fixture\+Store/);
      await expect(panel.locator(".filter-selection-count")).toHaveText(
        "1 selected",
      );
      const fresh = panel.getByRole("button", { name: /^Fresh\s/ });
      await expect(fresh.locator(".category-art")).toHaveCount(1);
      await expect(panel.locator(".storage-art")).toHaveCount(2);
      await fresh.click();
      await expect(fresh).toHaveAttribute("aria-pressed", "true");
      await expect(page).toHaveURL(/storage=fresh/);

      const help = panel.getByRole("button", {
        name: "About freshness filters",
        exact: true,
      });
      await help.scrollIntoViewIfNeeded();
      const before = await fresh.boundingBox();
      await help.hover();
      const tooltip = page.getByRole("tooltip");
      await expect(tooltip).toContainText("flyer text or an estimate");
      const after = await fresh.boundingBox();
      expect(after).toEqual(before);
      const bounds = (await tooltip.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(11);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 11);
      expect(bounds.y).toBeGreaterThanOrEqual(11);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(889);
      await tooltip.hover();
      await page.waitForTimeout(250);
      await expect(tooltip).toBeVisible();
      await page.mouse.move(width - 2, 2);
      await expect(tooltip).toHaveCount(0);
      await help.focus();
      await expect(tooltip).toBeVisible();
      await expect(help).toHaveAttribute(
        "aria-describedby",
        (await tooltip.getAttribute("id"))!,
      );
      await help.press("Escape");
      await expect(tooltip).toHaveCount(0);
      if (width < 900) await expect(panel).toHaveAttribute("role", "dialog");

      const endDate = panel.getByRole("checkbox", {
        name: "Not Expired",
        exact: true,
      });
      const wasChecked = await endDate.isChecked();
      await panel
        .getByRole("button", { name: "About not expired", exact: true })
        .click();
      await expect(tooltip).toContainText("Includes upcoming offers");
      expect(await endDate.isChecked()).toBe(wasChecked);
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCount(0);
      if (width < 900) {
        await expect(panel).toBeVisible();
        await panel
          .getByRole("button", { name: "Close filters", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: /^Filters/ }),
        ).toBeFocused();
      }
      const chip = page.getByRole("button", {
        name: "Remove filter Fixture Store",
        exact: true,
      });
      await expect(chip.locator(".store-logo")).toHaveCount(1);
      await page.reload();
      await expect(page.locator(".tile")).toHaveCount(48);
      await page.locator(".tile__name a").first().click();
      await page.locator(".detail > .nav__back").click();
      await expect(page).toHaveURL(/merchant=Fixture\+Store/);
      await expect(page).toHaveURL(/storage=fresh/);
      await expect(page).toHaveURL(/province=ON/);
      await expect(page).toHaveURL(/sort=price/);
      if (width < 900)
        await page.getByRole("button", { name: /^Filters/ }).click();
      await expect(store).toHaveAttribute("aria-pressed", "true");
      await panel
        .getByRole("searchbox", { name: "Find a store" })
        .fill("unmatched search");
      await expect(store).toBeVisible();
      await store.click();
      await expect(panel).toContainText("No stores match. Try another name.");
      await panel.getByRole("searchbox", { name: "Find a store" }).fill("");
      await panel.evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.screenshot({
        path: `test-results/browse-filters-${width}.png`,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    } finally {
      db.prepare(
        "UPDATE merchants SET logo_url=? WHERE name='Fixture Store'",
      ).run(original.logo_url);
      db.close();
    }
  });
}

test("failed logos use initials and unavailable saved stores remain removable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/items?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.facets.merchants = body.facets.merchants.map((store: object) => ({
      ...store,
      logoUrl,
    }));
    await route.fulfill({ response, json: body });
  });
  await page.route(logoUrl, (route) => route.abort());
  await page.goto("/?merchant=Neighbourhood%20Market%20With%20A%20Long%20Name");
  const panel = page.locator(".side");
  const missing = panel.getByRole("button", {
    name: /^Neighbourhood Market With A Long Name/,
  });
  await expect(missing).toHaveAttribute("aria-pressed", "true");
  await expect(missing.locator(".store-logo--fallback")).toHaveText("NM");
  await missing.click();
  await expect(page).not.toHaveURL(/merchant=/);
  const store = panel.getByRole("button", { name: /^Fixture Store/ });
  await expect(store.locator(".store-logo--fallback")).toHaveText("FS");
  await expect(store.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1280,
  );
  await page.unrouteAll({ behavior: "wait" });
});
