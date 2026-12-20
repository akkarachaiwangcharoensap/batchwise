import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { getDb } from "../lib/db";
import { offerPayload } from "../lib/offer-duplicates";
import {
  parseFilters,
  runQuery,
  getItem,
  plannerOffers,
  cartSnapshot,
  findSimilar,
} from "../lib/query";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flyer-duplicates-"));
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

const writer = new Database(process.env.FLYER_DB!);
type Row = Record<string, string | number | null>;
const original = writer.prepare("SELECT * FROM items WHERE id=1").get() as Row;
const flyer = writer.prepare("SELECT * FROM flyers WHERE id=1").get() as Row;
function insert(table: string, row: Row): number {
  const values = { ...row };
  delete values.id;
  return Number(
    writer
      .prepare(
        `INSERT INTO ${table} (${Object.keys(values).join(",")}) VALUES (${Object.keys(
          values,
        )
          .map(() => "?")
          .join(",")})`,
      )
      .run(...Object.values(values)).lastInsertRowid,
  );
}
let sequence = 0;
function copies(label: string) {
  const ids: number[] = [];
  for (let publication = 0; publication < 2; publication++) {
    const source = `publication-${++sequence}`;
    const fid = insert("flyers", {
      ...flyer,
      source_flyer_id: source,
      last_seen_at: `2026-11-${publication ? "12" : "10"} 12:00:00`,
    });
    writer
      .prepare(
        "INSERT INTO flyer_locations SELECT ?,location_id,last_seen_at FROM flyer_locations WHERE flyer_id=1",
      )
      .run(fid);
    ids.push(
      insert("items", {
        ...original,
        flyer_id: fid,
        source_item_id: source,
        name: `${label} Carrots 2 lb`,
        price: 2.97,
        price_display: "$2.97",
        cutout_image_url: `https://example.test/${source}.jpg`,
        item_url: `https://example.test/items/${source}`,
        raw_json: JSON.stringify({
          id: source,
          flyer_id: fid,
          name: `${label} Carrots 2 lb`,
          price: "2.97",
          brand: null,
          valid_from: original.valid_from,
          valid_to: original.valid_to,
          cutout_image_url: `https://example.test/${source}.jpg`,
          left: 10,
          right: 100,
          top: -10,
          bottom: -100,
        }),
      }),
    );
  }
  return ids;
}
const query = (label: string, params = "") =>
  runQuery(parseFilters(new URLSearchParams(`q=${label}&${params}`)));

test("republished offers collapse before facets, pagination, search and planner limits; saved IDs still resolve", () => {
  const [old, latest] = copies("Reprinted");
  const result = query("Reprinted", "limit=1&postal=K1N7K8");
  assert.equal(result.total, 1);
  assert.deepEqual(
    result.items.map((i) => i.item_id),
    [latest],
  );
  assert.equal(result.facets.categories[0].count, 1);
  assert.equal(result.facets.merchants[0].count, 1);
  assert.equal(query("Reprinted", "limit=1&offset=1").items.length, 0);
  assert.equal(query("Reprinted", "group=week").total, 1);
  const tagged = runQuery(
    parseFilters(
      new URLSearchParams(
        "product=Reprinted&product=missing&postal=K1N7K8&limit=1",
      ),
    ),
  );
  assert.equal(tagged.total, 1);
  assert.deepEqual(
    tagged.search!.terms.map((term) => term.count),
    [1, 0],
  );
  assert.deepEqual(
    tagged.items.map((item) => item.item_id),
    [latest],
  );
  const planner = plannerOffers(
    [{ key: "carrots", query: "Reprinted", kind: "product", store: "" }],
    [old, latest],
    "K1N7K8",
  );
  assert.deepEqual(
    planner.results.carrots.items.map((i) => i.item_id),
    [latest],
  );
  assert.equal(planner.saved.length, 2);
  assert.equal(cartSnapshot([old, latest], "K1N7K8", "ON").items.length, 2);
  assert.equal(getItem(old)!.item_id, old);
  assert.equal(getItem(latest)!.item_id, latest);
  assert.throws(
    () => getDb().prepare("DELETE FROM items").run(),
    /read.?only/i,
  );
});

test("a correction equal to the source price keeps the corrected copy; conflicting corrections remain separate", () => {
  const [old, latest] = copies("Corrected");
  const item = getItem(old)!;
  const seed = process.env.FLYER_PRICE_OVERRIDES!;
  try {
    for (const price of [2.97, 3.25]) {
      fs.writeFileSync(
        seed,
        JSON.stringify({
          version: 1,
          entries: [
            {
              key: item.price_key,
              price,
              updated_at: new Date().toISOString(),
            },
          ],
        }),
      );
      const result = query("Corrected");
      assert.equal(result.total, price === 2.97 ? 1 : 2);
      assert.equal(
        result.items.find((i) => i.item_id === old)!.price_basis,
        "manual",
      );
      assert.equal(getItem(latest)!.price, 2.97);
    }
  } finally {
    fs.unlinkSync(seed);
  }
});

test("distinct quantities, prices, terms, placements, dates, stores, flyer editions and locations are preserved", () => {
  const changes: [string, (id: number) => void][] = [
    [
      "Quantity",
      (id) =>
        writer
          .prepare("UPDATE items SET name=name||' 5 lb' WHERE id=?")
          .run(id),
    ],
    [
      "Price",
      (id) => writer.prepare("UPDATE items SET price=3.25 WHERE id=?").run(id),
    ],
    [
      "Terms",
      (id) =>
        writer
          .prepare(
            "UPDATE items SET raw_json=json_set(raw_json,'$.membership','required') WHERE id=?",
          )
          .run(id),
    ],
    [
      "Position",
      (id) =>
        writer
          .prepare(
            "UPDATE items SET raw_json=json_set(raw_json,'$.left',20) WHERE id=?",
          )
          .run(id),
    ],
    [
      "Dates",
      (id) =>
        writer
          .prepare(
            "UPDATE items SET valid_to=datetime(valid_to,'+1 day') WHERE id=?",
          )
          .run(id),
    ],
    [
      "Edition",
      (id) =>
        writer
          .prepare(
            "UPDATE flyers SET name='Different edition' WHERE id=(SELECT flyer_id FROM items WHERE id=?)",
          )
          .run(id),
    ],
    [
      "Location",
      (id) => {
        const loc = writer
          .prepare("INSERT INTO locations(postal_code) VALUES('H2X1Y4')")
          .run().lastInsertRowid;
        writer
          .prepare(
            "UPDATE flyer_locations SET location_id=? WHERE flyer_id=(SELECT flyer_id FROM items WHERE id=?)",
          )
          .run(loc, id);
      },
    ],
    [
      "Store",
      (id) => {
        const merchant = writer
          .prepare("INSERT INTO merchants(name) VALUES('Another Store')")
          .run().lastInsertRowid;
        writer
          .prepare(
            "UPDATE flyers SET merchant_id=? WHERE id=(SELECT flyer_id FROM items WHERE id=?)",
          )
          .run(merchant, id);
      },
    ],
    [
      "Missing",
      (id) =>
        writer.prepare("UPDATE items SET raw_json='{}' WHERE id=?").run(id),
    ],
    [
      "Malformed",
      (id) =>
        writer
          .prepare("UPDATE items SET raw_json='invalid' WHERE id=?")
          .run(id),
    ],
  ];
  for (const [label, change] of changes) {
    const [, latest] = copies(label);
    change(latest);
    assert.equal(query(label).total, 2, label);
  }
  assert.equal(query("Location", "postal=K1N7K8").total, 1);
  assert.equal(query("Location", "postal=H2X1Y4").total, 1);
});

test("archived copies share one offer in month/week summaries and preserve both detail pages", () => {
  const ids = copies("Archived");
  const before = query("Archived", "period=past").meta.totalCurrentItems;
  for (const id of ids)
    writer
      .prepare(
        "UPDATE items SET valid_from='2026-10-01 04:00:00',valid_to='2026-10-08 03:59:59' WHERE id=?",
      )
      .run(id);
  const result = query("Archived", "period=past&week=2026-10-01&group=week");
  assert.equal(result.total, 1);
  assert.equal(result.meta.totalCurrentItems, before - 1);
  assert.equal(result.meta.pastWeeks![0].items, 1);
  assert.equal(result.meta.pastWeeks![0].flyers, 1);
  assert.equal(query("Archived", "period=past&month=2026-10").total, 1);
  assert.ok(ids.every((id) => getItem(id)?.is_current === false));
});

test("similar offers do not repeat another store's republished listing", () => {
  const [old, latest] = copies("Similar");
  const probes = copies("Similar");
  const merchant = writer
    .prepare("INSERT INTO merchants(name) VALUES('Probe Store')")
    .run().lastInsertRowid;
  for (const id of probes)
    writer
      .prepare(
        "UPDATE flyers SET merchant_id=? WHERE id=(SELECT flyer_id FROM items WHERE id=?)",
      )
      .run(merchant, id);
  const [probe] = probes;
  const matches = findSimilar(getItem(probe)!, 100);
  assert.equal(
    matches.filter((i) => [old, latest].includes(i.item_id)).length,
    1,
  );
});

test("payload comparison ignores delivery identity and JSON key order while retaining unknown conditions", () => {
  const payload = {
    id: 1,
    flyer_id: 1,
    name: "Carrots",
    price: 2.97,
    left: 1,
    right: 2,
    top: -1,
    bottom: -2,
    conditions: { b: 2, a: 1 },
  };
  const reordered = Object.fromEntries(
    Object.entries({ ...payload, id: 2, flyer_id: 2 }).reverse(),
  );
  assert.equal(
    offerPayload(JSON.stringify(payload)),
    offerPayload(JSON.stringify(reordered)),
  );
  assert.notEqual(
    offerPayload(JSON.stringify(payload)),
    offerPayload(JSON.stringify({ ...payload, limit: 2 })),
  );
  for (const raw of [
    null,
    "invalid",
    "[]",
    "{}",
    JSON.stringify({ ...payload, left: null }),
  ])
    assert.equal(offerPayload(raw), null);
});
