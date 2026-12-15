import Database from "better-sqlite3";
import { test, expect } from "./fixtures";
import { savedPlan } from "./personal-data";

type Row = Record<string, string | number | null>;
const addedFlyers: number[] = [];
function seedOffers() {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  const item = db.prepare("SELECT * FROM items WHERE id=2").get() as Row;
  const flyer = db.prepare("SELECT * FROM flyers WHERE id=1").get() as Row;
  const insert = (table: string, row: Row) => {
    const values = { ...row };
    delete values.id;
    return Number(
      db
        .prepare(
          `INSERT INTO ${table} (${Object.keys(values).join(",")}) VALUES (${Object.keys(
            values,
          )
            .map(() => "?")
            .join(",")})`,
        )
        .run(...Object.values(values)).lastInsertRowid,
    );
  };
  try {
    return db.transaction(() => {
      const ids: number[] = [];
      const fetched = (
        db.prepare("SELECT datetime('now','-3 days') fetched").get() as {
          fetched: string;
        }
      ).fetched;
      const fid = insert("flyers", {
        ...flyer,
        name: "Comparison fixture flyer",
        source_flyer_id: `comparison-${Date.now()}`,
        items_fetched_at: fetched,
      });
      addedFlyers.push(fid);
      db.prepare(
        "INSERT INTO flyer_locations SELECT ?,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
      ).run(fid);
      for (let index = 0; index < 4; index++) {
        const price = index === 2 ? 3 : index === 3 ? 1 : 2;
        ids.push(
          insert("items", {
            ...item,
            flyer_id: fid,
            source_item_id: `comparison-${index}`,
            name: "Comparison Apples 1 kg",
            brand: "Orchard",
            price,
            price_display: `$${price}.00`,
            calc_unit_price: price / 10,
            item_url: `https://example.test/comparison/${index}`,
            link_source: "constructed",
            valid_to: index === 3 ? "2020-01-01 00:00:00" : item.valid_to,
            raw_json: JSON.stringify({
              id: `comparison-${index}`,
              flyer_id: fid,
              name: "Comparison Apples 1 kg",
              price,
              brand: "Orchard",
              left: index * 10,
              right: index * 10 + 5,
              top: 1,
              bottom: 5,
              terms: { limit: 2 },
            }),
          }),
        );
      }
      const unknown = insert("flyers", {
        ...flyer,
        name: "Unknown fetch fixture",
        source_flyer_id: `comparison-unknown-${Date.now()}`,
        items_fetched_at: null,
      });
      addedFlyers.push(unknown);
      db.prepare(
        "INSERT INTO flyer_locations SELECT ?,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
      ).run(unknown);
      insert("items", {
        ...item,
        flyer_id: unknown,
        source_item_id: "unknown-fetch",
        name: "Comparison Apples 1 kg",
        brand: "Orchard",
      });
      return { ids, fetched };
    })();
  } finally {
    db.close();
  }
}

test.afterEach(() => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  try {
    db.pragma("foreign_keys = ON");
    db.transaction(() => {
      for (const id of addedFlyers.splice(0))
        db.prepare("DELETE FROM flyers WHERE id=?").run(id);
    })();
  } finally {
    db.close();
  }
});

for (const width of [320, 1280]) {
  test(`comparison groups repeats, labels fetch age and preserves original links at ${width}px`, async ({
    page,
  }) => {
    const { ids } = seedOffers();
    const selected = ids[1];
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/item/${selected}`);
    await page
      .getByRole("button", {
        name: "Add Comparison Apples 1 kg to watchlist",
        exact: true,
      })
      .click();
    await page.getByRole("link", { name: /Deal watchlist/ }).click();
    await expect(page.locator(".watch-status")).toContainText("Active deal");
    const saved = await savedPlan(page);
    expect(saved.lists[0].entries[0].deal!.item_id).toBe(selected);
    expect(saved.lists[0].entries[0].deal!.comparison_group).toBeUndefined();
    const quantity = page.getByRole("spinbutton", {
      name: "Quantity for Comparison Apples 1 kg",
      exact: true,
    });
    await quantity.fill("2");
    await quantity.press("Enter");
    await page.locator(".watch-alternatives > summary").click();
    const offers = page.locator(".watch-alternative");
    await expect(offers).toHaveCount(3);
    const chosen = page.locator(".watch-alternative.is-selected");
    await expect(chosen).toContainText("Current selection");
    await expect(
      chosen.getByRole("link", { name: "Comparison Apples 1 kg", exact: true }),
    ).toHaveAttribute("href", `/item/${selected}`);
    await expect(chosen.locator(".watch-fetch-age")).toContainText(
      "Fetched 3 days ago · older data",
    );
    await expect(page.locator(".watch-alternatives")).not.toContainText(
      "$1.00",
    );
    await expect(
      offers.filter({ hasText: "Fetch time unavailable" }),
    ).toHaveCount(1);
    await chosen
      .getByText("2 appearances in this flyer", { exact: true })
      .click();
    await expect(chosen.locator(".watch-occurrences a")).toHaveCount(2);
    await expect(
      chosen.getByRole("link", { name: "View appearance 1", exact: true }),
    ).toHaveAttribute("href", `/item/${ids[0]}`);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({
      path: `test-results/watchlist-comparison-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await chosen
      .getByRole("link", { name: "View appearance 1", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/item/${ids[0]}$`));
    await page.locator(".nav__back").click();
    await expect(page).toHaveURL(/\/plan$/);
    await page.locator(".watch-alternatives > summary").click();
    await offers
      .filter({ hasText: "$3.00" })
      .getByRole("button", { name: "Use this deal", exact: true })
      .click();
    await expect(page.locator(".watch-alternative.is-selected")).toContainText(
      "$3.00",
    );
    const switched = await savedPlan(page);
    expect(switched.lists[0].entries[0].deal!.item_id).toBe(ids[2]);
    expect(switched.lists[0].entries[0].amount).toBe(2);
    await page.reload();
    await expect(page.locator(".watch-status")).toContainText("Active deal");
    await expect(quantity).toHaveValue("2");
  });
}
