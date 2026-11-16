import { savedUserFixture } from "./support/user-data";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { parseFilters, runQuery, getItem } from "../lib/query";
import { getDb } from "../lib/db";
import {
  archiveMonth,
  archiveMonthLabel,
  archiveWeek,
  archiveWeekLabel,
  flyerDay,
  weekStart,
  weekEnd,
  summarizeWeeks,
} from "../lib/flyer-history";
import { loadPrefs, savePrefs } from "../lib/prefs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flyer-history-tests-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
for (const [key, file] of Object.entries({
  FLYER_DB: "flyers.db",
  STATSCAN_DB: "statscan.db",
  BENCHMARK_DB: "benchmark.db",
  FLYER_PRICE_OVERRIDES: "item-prices.json",
  FLYER_CATEGORY_OVERRIDES: "item-categories.json",
}))
  process.env[key] = path.join(dir, file);
const now = new Date();
const monthAt = (offset: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
    .toISOString()
    .slice(0, 7);
const newest = monthAt(-1),
  older = monthAt(-2);
const writer = new Database(process.env.FLYER_DB!);
writer
  .prepare(
    "UPDATE items SET valid_from=?,valid_to=? WHERE id BETWEEN 101 AND 220",
  )
  .run(`${newest}-01 00:00:00`, `${newest}-20 00:00:00`);
writer
  .prepare(
    "UPDATE items SET valid_from=?,valid_to=? WHERE id BETWEEN 221 AND 340",
  )
  .run(`${older}-01 00:00:00`, `${older}-20 00:00:00`);
writer
  .prepare(
    "UPDATE items SET valid_from=datetime('now','+10 days'),valid_to=datetime('now','+20 days') WHERE id=341",
  )
  .run();
writer.prepare("INSERT INTO merchants(id,name) VALUES(99,'Old Store')").run();
writer
  .prepare(
    "INSERT INTO flyers(id,source_flyer_id,merchant_id,valid_from,valid_to,first_seen_at,last_seen_at) VALUES(99,'old-flyer',99,?,?,?,?)",
  )
  .run(
    `${newest}-01 00:00:00`,
    `${newest}-21 00:00:00`,
    `${newest}-01 00:00:00`,
    `${newest}-01 00:00:00`,
  );
writer
  .prepare(
    "INSERT INTO flyer_locations SELECT 99,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
  )
  .run();
writer
  .prepare(
    "UPDATE items SET flyer_id=99,valid_from=NULL,valid_to=NULL WHERE id=343",
  )
  .run();
writer.prepare("UPDATE items SET flyer_id=99 WHERE id=344").run();
writer
  .prepare(
    "INSERT INTO flyers(id,source_flyer_id,merchant_id,first_seen_at,last_seen_at) VALUES(98,'undated',99,datetime('now'),datetime('now'))",
  )
  .run();
writer
  .prepare(
    "UPDATE items SET flyer_id=98,valid_from=NULL,valid_to=NULL WHERE id=345",
  )
  .run();
writer.close();
const query = (qs = "") => runQuery(parseFilters(new URLSearchParams(qs)));

test("archive parameters validate months and retain the current default", () => {
  assert.equal(parseFilters(new URLSearchParams()).period, "current");
  assert.equal(parseFilters(new URLSearchParams("period=past")).sort, "recent");
  for (const value of [
    "2026-00",
    "2026-13",
    "2026-1",
    "2026-01-01",
    "2026-01' OR 1=1--",
    "",
  ])
    assert.equal(archiveMonth(value), "");
  assert.equal(archiveMonth("2026-01"), "2026-01");
  assert.equal(archiveMonthLabel("2026-01"), "January 2026");
  assert.equal(
    parseFilters(new URLSearchParams("period=all&month=2026-01")).month,
    "",
  );
});

test("past browsing separates expired, upcoming and undated offers using item dates with flyer fallback", () => {
  const current = query("limit=200"),
    past = query("period=past&limit=200");
  assert.equal(current.total, 108);
  assert.equal(past.total, 241);
  assert.equal(past.meta.totalCurrentItems, current.total);
  assert.equal(past.meta.totalPeriodItems, 241);
  assert.equal(current.meta.period, "current");
  assert.equal(current.meta.pastMonths, undefined);
  assert.deepEqual(past.meta.pastMonths, [
    { month: newest, items: 121 },
    { month: older, items: 120 },
  ]);
  assert.equal(getItem(343)!.is_current, false);
  assert.equal(getItem(344)!.is_current, true);
  assert.equal(getItem(345)!.is_current, true);
  assert.ok(!past.items.some((item) => [341, 344, 345].includes(item.item_id)));
  assert.ok(
    past.items.every((item) => Date.parse(item.valid_to!) < Date.now()),
  );
  assert.equal(past.items[0].valid_from!.slice(0, 7), newest);
});

test("archive month, search, store, postal and category filters apply before pagination and facets", () => {
  const month = query(`period=past&month=${older}&limit=200`);
  assert.equal(month.total, 120);
  assert.equal(
    month.facets.categories.find((f) => f.value === "produce")!.count,
    120,
  );
  assert.equal(
    month.facets.merchants.find((f) => f.value === "Fixture Store")!.count,
    120,
  );
  assert.equal(query(`period=past&month=${older}&merchant=Old+Store`).total, 0);
  assert.equal(
    query(
      `period=past&month=${newest}&merchant=Old+Store&q=kg+Apples&postal=K1N7K8`,
    ).total,
    1,
  );
  assert.equal(query("period=past&category=meat").total, 0);
  assert.equal(query("period=past&postal=H2X1Y4").total, 0);
  assert.equal(query("period=past&month=2026-13").total, 241);
  const first = query("period=past&limit=200"),
    second = query("period=past&limit=200&offset=200");
  assert.equal(second.items.length, 41);
  assert.equal(
    new Set([...first.items, ...second.items].map((item) => item.item_id)).size,
    241,
  );
  assert.throws(
    () => getDb().prepare("UPDATE items SET price=0").run(),
    /read.?only/i,
  );
});

test("archive URL choices persist using the database preference key", async () => {
  await savedUserFixture();
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: storage,
    configurable: true,
  });
  savePrefs(
    `period=past&month=${older}&merchant=Old+Store&q=Apples&not_expired=1`,
  );
  const saved = new URLSearchParams(loadPrefs()!);
  assert.equal(saved.get("period"), "past");
  assert.equal(saved.get("month"), older);
  assert.equal(saved.get("merchant"), "Old Store");
  assert.equal(saved.get("q"), "Apples");
  assert.equal(saved.get("not_expired"), "1");
});

test("shopping weeks use Thursday–Wednesday Eastern dates across DST and year boundaries", () => {
  assert.equal(flyerDay("2026-11-12 04:59:59"), "2026-11-11");
  assert.equal(flyerDay("2026-11-05 05:00:00"), "2026-11-05");
  assert.equal(flyerDay("2026-10-29 04:00:00"), "2026-10-29");
  assert.equal(flyerDay("2026-03-12 03:59:59"), "2026-03-11");
  assert.equal(flyerDay("2026-03-12 04:00:00"), "2026-03-12");
  assert.equal(flyerDay(null), null);
  assert.equal(flyerDay("bad date"), null);
  assert.equal(archiveWeek("2026-11-05"), "2026-11-05");
  assert.equal(archiveWeek("2026-11-02"), "");
  assert.equal(archiveWeek("2026-02-30"), "");
  assert.equal(archiveWeek("2024-02-29"), "2024-02-29");
  assert.equal(weekStart("2027-01-01"), "2026-12-31");
  assert.equal(weekEnd("2026-12-31"), "2027-01-06");
  assert.match(archiveWeekLabel("2026-12-31"), /2026.*2027/);
});

test("weekly summaries count overlapping offers with distinct flyers and stores", () => {
  assert.deepEqual(
    summarizeWeeks([
      { flyer: 1, store: "A", from: "2026-10-29", to: "2026-11-11", items: 5 },
      { flyer: 1, store: "A", from: "2026-11-05", to: "2026-11-11", items: 3 },
      { flyer: 2, store: "B", from: null, to: "2026-11-04", items: 2 },
      { flyer: 3, store: "B", from: "2026-11-12", to: "2026-11-11", items: 20 },
    ]),
    [
      {
        start: "2026-11-05",
        end: "2026-11-11",
        items: 8,
        flyers: 1,
        stores: 1,
      },
      {
        start: "2026-10-29",
        end: "2026-11-04",
        items: 7,
        flyers: 2,
        stores: 2,
      },
    ],
  );
});

test("weekly filtering precedes facets and pagination and the week list follows product/store filters", () => {
  const week = weekStart(`${newest}-15`);
  const selected = query(`period=past&week=${week}&limit=200`);
  assert.equal(selected.total, 121);
  assert.equal(selected.meta.selectedWeek, week);
  assert.equal(selected.meta.totalCurrentItems, 108);
  assert.equal(
    selected.facets.categories.find((f) => f.value === "produce")!.count,
    121,
  );
  assert.ok(
    selected.items.every(
      (item) =>
        flyerDay(item.valid_to)! >= week &&
        flyerDay(item.valid_from)! <= weekEnd(week),
    ),
  );
  const overview = selected.meta.pastWeeks!.find(
    (entry) => entry.start === week,
  )!;
  assert.deepEqual(overview, {
    start: week,
    end: weekEnd(week),
    items: 121,
    flyers: 2,
    stores: 2,
  });
  const store = query(`period=past&week=${week}&merchant=Old+Store`);
  assert.equal(store.total, 1);
  assert.ok(
    store.meta.pastWeeks!.every(
      (entry) => entry.stores === 1 && entry.flyers === 1 && entry.items === 1,
    ),
  );
  assert.deepEqual(
    query("period=past&q=not-a-saved-product").meta.pastWeeks,
    [],
  );
  assert.equal(query(`period=past&week=${week}&month=${older}`).total, 121);
  assert.equal(
    parseFilters(new URLSearchParams(`period=past&week=${week}&month=${older}`))
      .month,
    "",
  );
  assert.equal(parseFilters(new URLSearchParams(`week=${week}`)).week, "");
  assert.equal(
    query(`period=past&week=${week}&limit=100&offset=100`).items.length,
    21,
  );
  assert.ok(!("archive_from" in selected.items[0]));
  assert.ok(!("archive_to" in selected.items[0]));
  savePrefs(`period=past&week=${week}&merchant=Old+Store`);
  assert.equal(new URLSearchParams(loadPrefs()!).get("week"), week);
});

test("weekly Browse includes ended and upcoming offers in this week without changing active-only API defaults", () => {
  const start = weekStart(flyerDay(new Date().toISOString())!);
  const end = weekEnd(start);
  const toEasternMidnight = (day: string) => {
    for (let hour = 0; hour < 12; hour++) {
      const value = `${day}T${String(hour).padStart(2, "0")}:00:00Z`;
      if (flyerDay(value) === day) return value.replace("T", " ").slice(0, 19);
    }
    throw new Error("No Eastern midnight found");
  };
  const db = new Database(process.env.FLYER_DB!);
  const update = db.prepare(
    "UPDATE items SET valid_from=?,valid_to=? WHERE id=?",
  );
  const original = db
    .prepare(
      "SELECT id,valid_from,valid_to FROM items WHERE id IN (346,347,348)",
    )
    .all() as { id: number; valid_from: string; valid_to: string }[];
  try {
    update.run(toEasternMidnight(start), toEasternMidnight(start), 346);
    // A known later date in this week; its status follows the real timestamp.
    update.run(`${end} 23:00:00`, `${end} 23:59:59`, 347);
    update.run("2000-01-01 00:00:00", "2000-01-02 00:00:00", 348);
    const active = query("limit=200"),
      grouped = query("group=week&limit=200");
    assert.ok(!active.items.some((it) => it.item_id === 346));
    assert.equal(
      grouped.items.find((it) => it.item_id === 346)?.offer_status,
      "ended",
    );
    assert.ok(grouped.items.some((it) => it.item_id === 347));
    const notExpired = query("group=week&not_expired=1&limit=200");
    assert.ok(!notExpired.items.some((it) => it.item_id === 346));
    assert.ok(!notExpired.items.some((it) => it.item_id === 345));
    assert.ok(notExpired.items.some((it) => it.item_id === 347));
    assert.equal(notExpired.total, notExpired.items.length);
    assert.equal(
      notExpired.total,
      grouped.items.filter((it) => it.valid_to && it.offer_status !== "ended")
        .length,
    );
    assert.equal(
      notExpired.facets.categories.reduce((n, facet) => n + facet.count, 0),
      notExpired.total,
    );
    assert.equal(query("period=past&not_expired=1").total, 0);
    assert.equal(parseFilters(new URLSearchParams()).notExpired, false);
    assert.equal(
      parseFilters(new URLSearchParams("not_expired=1")).notExpired,
      true,
    );
    assert.ok(!grouped.items.some((it) => it.item_id === 348));
    assert.equal(grouped.meta.totalCurrentItems, active.total);
    assert.equal(grouped.meta.currentWeek, start);
    assert.equal(grouped.meta.grouping, "week");
    const past = query("period=past&group=week&limit=200");
    assert.ok(past.meta.pastWeeks!.every((week) => week.start < start));
    assert.ok(!past.items.some((it) => it.item_id === 346));
    assert.equal(query(`period=past&group=week&week=${start}`).total, 0);
    assert.equal(getItem(346)!.is_current, false);
  } finally {
    for (const row of original)
      update.run(row.valid_from, row.valid_to, row.id);
    db.close();
  }
});
