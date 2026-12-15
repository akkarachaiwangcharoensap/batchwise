import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { plannerOffers, getItem, runQuery, parseFilters } from "../lib/query";
import { repeatedOfferPayload } from "../lib/offer-duplicates";
import {
  comparisonOffers,
  containsOffer,
  fetchAge,
} from "../lib/watchlist-comparison";
import { snapshot } from "../lib/planner";
import type { FlyerItem } from "../lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "watchlist-comparison-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
for (const [key, file] of Object.entries({
  FLYER_DB: "flyers.db",
  STATSCAN_DB: "statscan.db",
  BENCHMARK_DB: "benchmark.db",
  USER_DB: "user.db",
  FLYER_PRICE_OVERRIDES: "item-prices.json",
  FLYER_CATEGORY_OVERRIDES: "item-categories.json",
  PIPELINE_STATE_DIR: "state",
}))
  process.env[key] = path.join(dir, file);
const writer = new Database(process.env.FLYER_DB!);
type Row = Record<string, string | number | null>;
const base = writer.prepare("SELECT * FROM items WHERE id=2").get() as Row;
const flyer = writer.prepare("SELECT * FROM flyers WHERE id=1").get() as Row;
let sequence = 0;
function insert(table: string, row: Row) {
  const data = { ...row };
  delete data.id;
  return Number(
    writer
      .prepare(
        `INSERT INTO ${table} (${Object.keys(data).join(",")}) VALUES (${Object.keys(
          data,
        )
          .map(() => "?")
          .join(",")})`,
      )
      .run(...Object.values(data)).lastInsertRowid,
  );
}
function repeats(
  label: string,
  count: number,
  change?: (row: Row, index: number) => void,
) {
  const fid = insert("flyers", {
    ...flyer,
    source_flyer_id: `repeats-${++sequence}`,
    name: `${label} flyer`,
    items_fetched_at: "2026-12-10 12:00:00",
  });
  writer
    .prepare(
      "INSERT INTO flyer_locations SELECT ?,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
    )
    .run(fid);
  const ids: number[] = [];
  writer.transaction(() => {
    for (let index = 0; index < count; index++) {
      const row: Row = {
        ...base,
        flyer_id: fid,
        source_item_id: `${label}-${index}`,
        name: `${label} Apples 1 kg`,
        brand: "Orchard",
        item_url: `https://example.test/${label}/${index}`,
        link_source: "constructed",
        raw_json: JSON.stringify({
          id: `${label}-${index}`,
          flyer_id: fid,
          name: `${label} Apples 1 kg`,
          price: 2,
          brand: "Orchard",
          left: index * 10,
          right: index * 10 + 5,
          top: 1,
          bottom: 5,
          cutout_image_url: `https://example.test/${index}.png`,
          terms: { limit: 2 },
        }),
      };
      change?.(row, index);
      ids.push(insert("items", row));
    }
  })();
  return { fid, ids };
}
const search = (query: string, ids: number[] = [], postal = "K1N7K8") =>
  plannerOffers(
    [{ key: "test", kind: "product", query, store: "" }],
    ids,
    postal,
  );
after(() => writer.close());

test("watchlist groups repeated placements, prefers saved IDs and preserves all original links and Browse rows", () => {
  const { ids } = repeats("Repeated", 4);
  const result = search("Repeated", [ids[0], ids[3]]);
  const [offer] = result.results.test.items;
  assert.equal(result.results.test.items.length, 1);
  assert.deepEqual(offer.comparison_group?.source_item_ids, ids);
  assert.equal(offer.item_id, ids[0]);
  assert.match(offer.items_fetched_at!, /^2026-12-10T12:00:00Z$/);
  assert.equal(result.saved.length, 2);
  assert.ok(containsOffer(offer, ids[3]));
  const selected = result.saved.find((item) => item.item_id === ids[3])!;
  const displayed = comparisonOffers(result.results.test.items, selected);
  assert.equal(displayed.length, 1);
  assert.equal(displayed[0].item_id, ids[3]);
  assert.deepEqual(displayed[0].comparison_group?.source_item_ids, ids);
  assert.equal(snapshot(displayed[0]).item_id, ids[3]);
  assert.equal(snapshot(displayed[0]).items_fetched_at, undefined);
  assert.equal(snapshot(displayed[0]).comparison_group, undefined);
  assert.equal(
    runQuery(parseFilters(new URLSearchParams("q=Repeated"))).total,
    4,
  );
  for (const id of ids) assert.equal(getItem(id)!.item_id, id);
  assert.equal(
    (
      writer
        .prepare("SELECT count(*) n FROM items WHERE id IN (?,?,?,?)")
        .get(...ids) as { n: number }
    ).n,
    4,
  );
  assert.equal("repeat_key" in offer, false);
  assert.equal("repeat_rank" in offer, false);
});

test("different price, package, brand, conditions, dates, or incomplete evidence remain separate", () => {
  const cases: [string, (row: Row) => void][] = [
    [
      "Price",
      (row) => {
        row.price = 3;
      },
    ],
    [
      "Size",
      (row) => {
        row.calc_basis = "package size '2 kg'";
      },
    ],
    [
      "Brand",
      (row) => {
        row.brand = "Another orchard";
      },
    ],
    [
      "Condition",
      (row) => {
        const raw = JSON.parse(String(row.raw_json));
        raw.membership = "required";
        row.raw_json = JSON.stringify(raw);
      },
    ],
    [
      "Date",
      (row) => {
        row.valid_to = "2099-12-31 23:59:59";
      },
    ],
    [
      "Missing",
      (row) => {
        row.raw_json = "{}";
      },
    ],
    [
      "Malformed",
      (row) => {
        row.raw_json = "broken";
      },
    ],
    [
      "NoPrice",
      (row) => {
        row.price = null;
      },
    ],
    [
      "Storage",
      (row) => {
        row.storage = "frozen";
      },
    ],
  ];
  for (const [label, change] of cases) {
    repeats(`Keep${label}`, 2, (row, index) => {
      if (index) change(row);
    });
    assert.equal(search(`Keep${label}`).results.test.items.length, 2, label);
  }
  const first = repeats("SeparateFlyer", 1);
  const second = repeats("SeparateFlyer", 1);
  writer
    .prepare("UPDATE flyers SET name='SeparateFlyer second edition' WHERE id=?")
    .run(second.fid);
  assert.equal(search("SeparateFlyer").results.test.items.length, 2);
  const location = writer
    .prepare("INSERT INTO locations(postal_code) VALUES('H2X1Y4')")
    .run().lastInsertRowid;
  writer
    .prepare("UPDATE flyer_locations SET location_id=? WHERE flyer_id=?")
    .run(location, second.fid);
  assert.equal(
    search("SeparateFlyer", [], "K1N7K8").results.test.items[0].item_id,
    first.ids[0],
  );
  assert.equal(
    search("SeparateFlyer", [], "H2X1Y4").results.test.items[0].item_id,
    second.ids[0],
  );
});

test("conflicting manual corrections split repeat groups without losing saved rows", () => {
  const { ids } = repeats("CorrectedRepeat", 2);
  const priceKey = getItem(ids[1])!.price_key;
  const seed = process.env.FLYER_PRICE_OVERRIDES!;
  fs.writeFileSync(
    seed,
    JSON.stringify({
      version: 1,
      entries: [
        { key: priceKey, price: 4, updated_at: new Date().toISOString() },
      ],
    }),
  );
  try {
    const result = search("CorrectedRepeat", ids);
    assert.equal(result.results.test.items.length, 2);
    assert.equal(
      result.saved.find((item) => item.item_id === ids[1])!.price,
      4,
    );
    assert.equal(getItem(ids[0])!.price, 2);
  } finally {
    fs.unlinkSync(seed);
  }
});

test("repeat grouping precedes the API limit and keeps saved IDs in a bounded distinct result", () => {
  const crowded = repeats("Crowded", 550);
  const distinct = repeats("Crowded", 2, (row, index) => {
    row.price = index + 3;
  });
  const result = search("Crowded", [crowded.ids[549]]);
  assert.equal(result.results.test.truncated, false);
  assert.equal(result.results.test.items.length, 3);
  assert.equal(result.results.test.items[0].item_id, crowded.ids[549]);
  assert.equal(
    result.results.test.items[0].comparison_group?.source_item_ids.length,
    550,
  );
  assert.ok(
    result.results.test.items.some((item) => item.item_id === distinct.ids[1]),
  );
  const bounded = repeats("Bounded", 502, (row, index) => {
    const raw = JSON.parse(String(row.raw_json));
    raw.terms.limit = index;
    row.raw_json = JSON.stringify(raw);
  });
  const limited = search("Bounded", [bounded.ids[501]]);
  assert.equal(limited.results.test.items.length, 500);
  assert.equal(limited.results.test.truncated, true);
  assert.equal(limited.results.test.items[0].item_id, bounded.ids[501]);
  assert.equal(limited.saved[0].item_id, bounded.ids[501]);
});

test("fetch labels use successful flyer fetch time, not listing or item-update timestamps", () => {
  const { fid, ids } = repeats("OldFetch", 2);
  writer
    .prepare(
      "UPDATE flyers SET items_fetched_at='2020-01-01 12:00:00',last_seen_at=datetime('now') WHERE id=?",
    )
    .run(fid);
  writer
    .prepare(
      "UPDATE items SET updated_at=datetime('now'),last_seen_at=datetime('now') WHERE flyer_id=?",
    )
    .run(fid);
  const result = search("OldFetch", [ids[1]]);
  assert.equal(result.results.test.items.length, 1);
  assert.equal(
    result.results.test.items[0].items_fetched_at,
    "2020-01-01T12:00:00Z",
  );
  assert.equal(result.saved[0].items_fetched_at, "2020-01-01T12:00:00Z");
  writer.prepare("UPDATE flyers SET items_fetched_at=NULL WHERE id=?").run(fid);
  assert.equal(search("OldFetch").results.test.items[0].items_fetched_at, null);
});

test("grouping needs complete source payloads and never compares only product names", () => {
  const raw = {
    id: 1,
    flyer_id: 1,
    name: "Apples",
    price: 2,
    left: 1,
    right: 2,
    top: 3,
    bottom: 4,
    terms: { limit: 2 },
  };
  assert.equal(
    repeatedOfferPayload(JSON.stringify(raw)),
    repeatedOfferPayload(JSON.stringify({ ...raw, id: 2, left: 99 })),
  );
  assert.notEqual(
    repeatedOfferPayload(JSON.stringify(raw)),
    repeatedOfferPayload(JSON.stringify({ ...raw, terms: { limit: 1 } })),
  );
  for (const value of [
    null,
    "[]",
    "{}",
    "invalid",
    JSON.stringify({ ...raw, left: null }),
  ])
    assert.equal(repeatedOfferPayload(value), null);
  const plain = { item_id: 1, name: "Apples" } as FlyerItem;
  assert.equal(
    comparisonOffers([plain, { ...plain, item_id: 2 }], null).length,
    2,
  );
});

test("fetch age handles old, missing, malformed and future timestamps without hiding valid data", () => {
  const now = Date.parse("2026-12-12T15:00:00Z");
  assert.equal(fetchAge("2026-12-12T14:59:55Z", now).text, "Fetched just now");
  assert.equal(
    fetchAge("2026-12-12T14:30:00Z", now).text,
    "Fetched 30 min ago",
  );
  assert.equal(fetchAge("2026-12-12T12:00:00Z", now).text, "Fetched 3 hr ago");
  assert.equal(fetchAge("2026-12-11T14:00:00Z", now).text, "Fetched 1 day ago");
  assert.equal(fetchAge("2026-12-10T15:00:00Z", now).older, true);
  for (const at of [null, undefined, "invalid", "2099-01-01T00:00:00Z"])
    assert.equal(fetchAge(at, now).text, "Fetch time unavailable");
});
