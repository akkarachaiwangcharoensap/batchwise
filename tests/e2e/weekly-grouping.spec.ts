import { test, expect } from "./fixtures";
import Database from "better-sqlite3";
import {
  currentFlyerWeek,
  weekEnd,
  archiveWeekLabel,
  flyerDay,
} from "../../lib/flyer-history";

const start = currentFlyerWeek();
const end = weekEnd(start);
const midnight = (() => {
  for (let hour = 0; hour < 12; hour++) {
    const value = `${start}T${String(hour).padStart(2, "0")}:00:00Z`;
    if (flyerDay(value) === start) return value.replace("T", " ").slice(0, 19);
  }
  throw new Error("No Eastern midnight");
})();

test.beforeAll(() => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.transaction(() => {
    db.prepare(
      "INSERT INTO merchants(id,name) VALUES(991,'Weekly Date Store')",
    ).run();
    db.prepare(
      "INSERT INTO flyers(id,source_flyer_id,merchant_id,name,valid_from,valid_to,first_seen_at,last_seen_at) VALUES(991,'weekly-date-fixture',991,'This week',?,?,datetime('now'),datetime('now'))",
    ).run(midnight, `${end} 23:59:59`);
    const insert =
      db.prepare(`INSERT INTO items(id,flyer_id,source_item_id,name,price,valid_from,valid_to,category,storage,first_seen_at,last_seen_at,updated_at)
      VALUES(?,991,?,?,1.25,?,?,'produce','fresh',datetime('now'),datetime('now'),datetime('now'))`);
    insert.run(
      9970,
      "ended-this-week",
      "Ended weekly apples",
      midnight,
      midnight,
    );
    insert.run(
      9971,
      "later-this-week",
      "Later weekly apples",
      `${end} 23:00:00`,
      `${end} 23:59:59`,
    );
    insert.run(
      9972,
      "old-week",
      "Old weekly apples",
      "2000-01-01 00:00:00",
      "2000-01-02 00:00:00",
    );
  })();
  db.close();
});

test.afterAll(() => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  db.transaction(() => {
    db.prepare("DELETE FROM items WHERE flyer_id=991").run();
    db.prepare("DELETE FROM flyers WHERE id=991").run();
    db.prepare("DELETE FROM merchants WHERE id=991").run();
  })();
  db.close();
});

for (const width of [390, 1280]) {
  test(`this week groups by offer dates and keeps honest labels and back navigation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?merchant=Weekly+Date+Store");
    await expect(page.locator(".tile")).toHaveCount(2);
    await expect(page.locator(".archive-notice")).toContainText(
      archiveWeekLabel(start),
    );
    const ended = page
      .locator(".tile")
      .filter({ hasText: "Ended weekly apples" });
    await expect(ended.locator(".tile__past")).toContainText(
      "Past price · Ended",
    );
    const later = page
      .locator(".tile")
      .filter({ hasText: "Later weekly apples" });
    await expect(later.locator(".tile__dates")).toContainText("Starts");
    await expect(
      page.getByText("Old weekly apples", { exact: true }),
    ).toHaveCount(0);
    const active = await (
      await page.request.get("/api/items?merchant=Weekly+Date+Store")
    ).json();
    expect(
      active.items.some((item: { item_id: number }) => item.item_id === 9970),
    ).toBe(false);
    await ended.locator(".tile__link").click();
    await expect(page.locator(".detail__info .notice")).toContainText(
      "no longer valid",
    );
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(page.locator(".tile")).toHaveCount(2);
    await page
      .getByRole("button", { name: "Previous flyers", exact: true })
      .click();
    const response = await (
      await page.request.get(
        "/api/items?period=past&group=week&merchant=Weekly+Date+Store",
      )
    ).json();
    expect(
      response.meta.pastWeeks.every(
        (week: { start: string }) => week.start < start,
      ),
    ).toBe(true);
    await expect(page.locator(".tile")).toHaveCount(1);
    await expect(page.locator(".tile")).toContainText("Old weekly apples");
    await page
      .getByRole("button", { name: "Current flyers", exact: true })
      .click();
    await expect(page.locator(".tile")).toHaveCount(2);
    await page.screenshot({
      path: `test-results/weekly-current-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}
