import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

const now = new Date();
const monthAt = (offset: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
    .toISOString()
    .slice(0, 7);
const newest = monthAt(-1),
  older = monthAt(-2);

test.beforeAll(() => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.transaction(() => {
    db.prepare(
      "INSERT INTO merchants(id,name) VALUES(990,'Archive Store')",
    ).run();
    db.prepare(
      "INSERT INTO flyers(id,source_flyer_id,merchant_id,name,valid_from,valid_to,first_seen_at,last_seen_at) VALUES(990,'archive-ui-fixture',990,'Previous fixture flyer',?,?,?,?)",
    ).run(
      `${older}-01 00:00:00`,
      `${older}-20 00:00:00`,
      `${older}-01 00:00:00`,
      `${older}-01 00:00:00`,
    );
    db.prepare(
      "INSERT INTO flyer_locations SELECT 990,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
    ).run();
    const insert =
      db.prepare(`INSERT INTO items(id,flyer_id,source_item_id,name,price,valid_from,valid_to,category,category_basis,category_confidence,storage,storage_basis,calc_unit_price,calc_unit,calc_basis,first_seen_at,last_seen_at,updated_at)
      VALUES(?,990,?,'Historical Apples 1 kg',1.25,?,?,'produce','name','high','fresh','assumed',0.125,'per_100g','1 kg package',datetime('now'),datetime('now'),datetime('now'))`);
    for (let index = 0; index < 66; index++) {
      const month = index < 42 ? newest : older;
      insert.run(
        9000 + index,
        `history-${index}`,
        `${month}-01 00:00:00`,
        `${month}-20 00:00:00`,
      );
    }
  })();
  db.close();
});

test.afterAll(() => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.transaction(() => {
    db.prepare("DELETE FROM items WHERE flyer_id=990").run();
    db.prepare("DELETE FROM flyer_locations WHERE flyer_id=990").run();
    db.prepare("DELETE FROM flyers WHERE id=990").run();
    db.prepare("DELETE FROM merchants WHERE id=990").run();
  })();
  db.close();
});

for (const width of [390, 1280]) {
  test(`previous flyers support month, search, filtering and detail/back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?q=apples&province=CA");
    await expect(page.locator(".tile")).toHaveCount(48);
    await expect(
      page.getByRole("button", { name: "Current flyers", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".tile__past")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Previous flyers", exact: true })
      .click();
    await expect(page).toHaveURL(/period=past/);
    await expect(page.locator(".count")).toContainText("66 items");
    await expect(page.locator(".tile__past")).toHaveCount(48);
    await expect(page.locator(".tile__past").first()).toContainText(
      "Past price · Ended",
    );
    await expect(page.locator(".archive-notice")).toContainText(
      "These offers have ended",
    );
    await expect(page.getByLabel("Sort by")).toHaveValue("recent");
    await page
      .getByRole("button", { name: "Show 18 more", exact: true })
      .click();
    await expect(page.locator(".tile")).toHaveCount(66);
    await page.locator(".tile__link").first().click();
    await expect(page.locator("h1")).toHaveText("Historical Apples 1 kg");
    await expect(page.locator(".detail__info .notice")).toContainText(
      "no longer valid",
    );
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page.locator(".tile")).toHaveCount(66);
    await expect(page).toHaveURL(/period=past/);
    await page.getByText("Other date options", { exact: true }).click();
    await page
      .getByLabel("Flyers ended in", { exact: true })
      .selectOption(older);
    await expect(page.locator(".count")).toContainText("24 items");
    await expect(page.locator(".tile")).toHaveCount(24);
    await page.reload();
    await expect(
      page.getByLabel("Flyers ended in", { exact: true }),
    ).toHaveValue(older);
    await expect(
      page.getByRole("button", { name: "Previous flyers", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const search = page.getByRole("combobox", {
      name: "Filter flyer products",
      exact: true,
    });
    await search.fill("historical apples");
    const suggestions = page.getByRole("listbox", {
      name: "Filter flyer products suggestions",
    });
    await expect(suggestions.getByRole("option")).toHaveCount(8);
    await expect(suggestions.getByRole("option").first()).toContainText(
      "Past price · Ended",
    );
    await search.press("Enter");
    await expect(page).toHaveURL(/period=past/);
    await expect(page).toHaveURL(new RegExp(`month=${older}`));
    await expect(page.locator(".tile")).toHaveCount(24);
    if (width < 900)
      await page.getByRole("button", { name: /^Filters/ }).click();
    await page
      .getByRole("button", { name: "Archive Store 24", exact: true })
      .click();
    if (width < 900)
      await page
        .getByRole("button", { name: "Show 24 items", exact: true })
        .click();
    await expect(page).toHaveURL(/merchant=Archive\+Store/);
    await page.screenshot({
      path: `test-results/flyer-history-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await search.fill("nothing-in-the-archive");
    await search.press("Enter");
    await expect(
      page.getByRole("heading", {
        name: "Nothing matches these filters",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .locator(".state")
      .getByRole("button", { name: "Reset filters", exact: true })
      .click();
    await expect(page).toHaveURL(/\?period=past$/);
    await expect(page.locator(".count")).toContainText("66 items");
    await page
      .getByRole("button", { name: "Current flyers", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "This week’s flyer prices",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator(".tile")).toHaveCount(48);
    await expect(page.locator(".tile__past")).toHaveCount(0);
    await expect(
      page.getByLabel("Flyers ended in", { exact: true }),
    ).toHaveCount(0);
  });
}

for (const width of [390, 1280]) {
  test(`weekly archive links, adjacent navigation and detail/back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?period=past&q=historical&merchant=Archive+Store");
    const { meta } = await (
      await page.request.get(
        "/api/items?period=past&q=historical&merchant=Archive+Store",
      )
    ).json();
    const weeks = meta.pastWeeks as { start: string; items: number }[];
    expect(weeks.length).toBeGreaterThan(2);
    const list = page.getByRole("list", {
      name: "Saved weekly flyer data",
      exact: true,
    });
    await expect(list).toBeVisible();
    await expect(page.getByLabel("Flyer week", { exact: true })).toHaveCount(0);
    const links = list.getByRole("link");
    await expect(links.first()).toContainText(`${weeks[0].items} offers`);
    await expect(links.first()).toContainText("1 flyer · 1 store");
    await expect(links.first()).toHaveAttribute("href", /q=historical/);
    await expect(links.first()).toHaveAttribute(
      "href",
      /merchant=Archive\+Store/,
    );
    await page.screenshot({
      path: `test-results/weekly-index-${width}.png`,
      fullPage: false,
    });
    await links.first().click();
    await expect(page).toHaveURL(new RegExp(`week=${weeks[0].start}`));
    await expect(page.getByLabel("Flyer week", { exact: true })).toHaveValue(
      weeks[0].start,
    );
    await expect(page.locator(".count")).toContainText(
      `${weeks[0].items} items`,
    );
    await expect(list).not.toBeVisible();
    await expect(page.locator(".weekly-archive__selected")).toHaveCount(0);
    if (width < 640) {
      const picker = await page
        .getByLabel("Flyer week", { exact: true })
        .boundingBox();
      const navigation = await page
        .getByRole("group", { name: "Navigate flyer weeks", exact: true })
        .boundingBox();
      expect(navigation!.y).toBeGreaterThanOrEqual(picker!.y + picker!.height);
      expect(picker!.width).toBeGreaterThan(200);
    }

    await expect(
      page.getByRole("button", { name: "Newer week", exact: true }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Older week", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`week=${weeks[1].start}`));
    await expect(page.locator(".count")).toContainText(
      `${weeks[1].items} items`,
    );
    await page.getByRole("button", { name: "Newer week", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`week=${weeks[0].start}`));
    const last = weeks.at(-1)!;
    await page
      .getByLabel("Flyer week", { exact: true })
      .selectOption(last.start);
    await expect(page.locator(".count")).toContainText(`${last.items} items`);
    await page.reload();
    await expect(page.getByLabel("Flyer week", { exact: true })).toHaveValue(
      last.start,
    );
    const before = page.url();
    await page.locator(".tile__link").first().click();
    await expect(page.locator(".detail__info .notice")).toContainText(
      "no longer valid",
    );
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(before);
    await expect(page.locator(".count")).toContainText(`${last.items} items`);
    await page.screenshot({
      path: `test-results/weekly-selected-${width}.png`,
      fullPage: false,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("link", { name: "View all saved weeks", exact: true })
      .click();
    await expect(list).toBeVisible();
    await expect(page).not.toHaveURL(/week=/);
    await page
      .getByRole("button", { name: "Current flyers", exact: true })
      .click();
    await expect(page.getByLabel("Flyer week", { exact: true })).toHaveCount(0);
    await expect(page).not.toHaveURL(/week=/);
  });
}
