import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import {
  normalizeProducts,
  productSearch,
  ProductSearchError,
  setProductSearch,
  appendProductDraft,
} from "../lib/product-search";
import { getItem, parseFilters, runQuery } from "../lib/query";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grocery-search-tests-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
process.env.PIPELINE_STATE_DIR = path.join(dir, "state");
process.env.PIPELINE_RAW_DIR = path.join(dir, "raw");
process.env.FLYER_PRICE_OVERRIDES = path.join(dir, "item-prices.json");
process.env.FLYER_CATEGORY_OVERRIDES = path.join(dir, "item-categories.json");
process.env.FLYER_DB = path.join(dir, "flyers.db");
process.env.STATSCAN_DB = path.join(dir, "statscan.db");
process.env.BENCHMARK_DB = path.join(dir, "benchmark.db");
const db = new Database(process.env.FLYER_DB);
const names = [
  "Milk 2% 1 L",
  "Eggs 12 each",
  "Milk chocolate",
  "Chicken breast 1 kg",
  "Buttermilk",
  "100% juice",
  "Special_ item",
  "Farmer's bread",
];
names.forEach((name, index) =>
  db
    .prepare("UPDATE items SET name=?, brand=?, category=? WHERE id=?")
    .run(
      name,
      index === 3 ? "Farm" : null,
      index < 2 || index === 4 ? "dairy_eggs" : index === 3 ? "meat" : "pantry",
      index + 1,
    ),
);
const sourceHash = (
  db.prepare("SELECT content_hash FROM items WHERE id=4").get() as {
    content_hash: string;
  }
).content_hash;
db.close();
const query = (qs: string) => runQuery(parseFilters(new URLSearchParams(qs)));

test("grocery input preserves multiword names and first labels, deduplicates and rejects excess without truncating", () => {
  assert.deepEqual(
    normalizeProducts([
      " Milk ",
      "milk",
      "chicken   breast",
      "",
      "CHICKEN breast",
    ]),
    ["Milk", "chicken breast"],
  );
  assert.throws(() => normalizeProducts(["x".repeat(101)]), ProductSearchError);
  assert.throws(
    () => normalizeProducts(Array.from({ length: 21 }, (_, i) => `food${i}`)),
    ProductSearchError,
  );
  assert.deepEqual(
    productSearch(
      new URLSearchParams(
        "q=Milk&product=eggs&product=milk&product_focus=EGGS",
      ),
    ),
    {
      active: true,
      terms: ["Milk", "eggs"],
      focus: "eggs",
    },
  );
  assert.equal(
    productSearch(new URLSearchParams("product=milk&product_focus=chicken"))
      .focus,
    null,
  );
  assert.equal(
    productSearch(new URLSearchParams("q=milk&product_focus=milk")).active,
    false,
  );
  assert.equal(productSearch(new URLSearchParams("product=")).active, true);
});

test("list URLs preserve independent filters and clear pagination, legacy search and removed focus", () => {
  const params = setProductSearch(
    "q=old&merchant=Metro&province=ON&limit=96&offset=48&product_focus=old",
    ["milk", "eggs"],
    "eggs",
  );
  assert.equal(
    params.toString(),
    "merchant=Metro&province=ON&product=milk&product=eggs&product_focus=eggs",
  );
  assert.equal(
    setProductSearch(params.toString(), ["milk"], "eggs").get("product_focus"),
    null,
  );
  assert.equal(setProductSearch("", []).toString(), "product=");
});

test("comma and newline drafts create whole grocery tags without changing literal query semantics", () => {
  const added = appendProductDraft(
    "q=old&merchant=Metro&offset=48",
    " Milk, eggs\nchicken breast, MILK",
  );
  assert.deepEqual(added.getAll("product"), ["Milk", "eggs", "chicken breast"]);
  assert.equal(added.get("merchant"), "Metro");
  assert.equal(added.has("q"), false);
  const appended = appendProductDraft(
    "product=milk&product_focus=milk",
    "eggs, bread",
  );
  assert.deepEqual(appended.getAll("product"), ["milk", "eggs", "bread"]);
  assert.equal(appended.has("product_focus"), false);
  const twenty = Array.from(
    { length: 20 },
    (_, index) => `grocery ${index} ${"x".repeat(80)}`,
  );
  assert.deepEqual(
    appendProductDraft("", twenty.join(",")).getAll("product"),
    twenty,
  );
  assert.throws(
    () => appendProductDraft(added.toString(), "x".repeat(101)),
    ProductSearchError,
  );
  assert.equal(parseFilters(new URLSearchParams("q=milk,eggs")).q, "milk,eggs");
});

test("list search is OR across groceries, AND within a grocery, and counts overlap before pagination", () => {
  assert.equal(query("q=milk+eggs").total, 0);
  assert.equal(query("q=milk").search, undefined);
  const result = query(
    "product=milk&product=eggs&product=chocolate&product=missing&limit=1&offset=1",
  );
  assert.equal(result.total, 4);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.search, {
    terms: [
      { value: "milk", count: 3 },
      { value: "eggs", count: 1 },
      { value: "chocolate", count: 1 },
      { value: "missing", count: 0 },
    ],
    focus: null,
  });
  assert.equal(query("product=chicken+Farm&product=missing").total, 1);
  assert.equal(query("product=chicken+eggs&product=missing").total, 0);
  assert.equal(query("q=eggs&product=milk").total, 4);
  assert.equal(query("product=apples&limit=1").search!.terms[0].count, 342);
});

test("focus narrows items and facets while all grocery counts honor the independent filters", () => {
  const focused = query(
    "product=milk&product=eggs&product=apples&product_focus=EGGS&limit=1",
  );
  assert.equal(focused.total, 1);
  assert.equal(focused.items[0].name, "Eggs 12 each");
  assert.equal(focused.search!.focus, "eggs");
  assert.deepEqual(
    focused.search!.terms.map((t) => t.count),
    [3, 1, 342],
  );
  assert.deepEqual(
    focused.facets.categories.map((t) => t.value),
    ["dairy_eggs"],
  );
  const restricted = query(
    "product=milk&product=eggs&category=dairy_eggs&postal=K1N7K8&merchant=Fixture+Store",
  );
  assert.equal(restricted.total, 3);
  assert.deepEqual(
    restricted.search!.terms.map((t) => t.count),
    [2, 1],
  );
  const empty = query("product=milk&product=eggs&merchant=missing");
  assert.equal(empty.total, 0);
  assert.deepEqual(
    empty.search!.terms.map((t) => t.count),
    [0, 0],
  );
  assert.equal(
    query("product=milk&product=eggs&product_focus=missing").total,
    4,
  );
});

test("literal wildcard characters and SQL-like grocery names cannot broaden matches", () => {
  for (const [term, count] of [
    ["%", 2],
    ["_", 1],
    ["Farmer's", 1],
    ["%'; DROP TABLE items;--", 0],
  ] as const) {
    const params = new URLSearchParams({ product: term });
    const result = query(params.toString());
    assert.equal(result.total, count, term);
    assert.equal(result.search!.terms[0].count, count, term);
  }
  assert.equal(query("product=").total, 350);
});

test("grocery counts use the same average projection, temporal scope and effective corrections as listings", () => {
  const single = query("q=apples&average=below");
  const list = query("product=apples&product=missing&average=below&limit=1");
  assert.equal(list.total, single.total);
  assert.equal(list.search!.terms[0].count, single.total);
  assert.equal(query("product=apples&period=past").search!.terms[0].count, 0);
  const weekly = query("product=apples&group=week");
  assert.equal(
    weekly.search!.terms[0].count,
    query("q=apples&group=week").total,
  );
  const source = getItem(4)!;
  const file = path.join(dir, "state", "product-details.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      offers: {
        [source.category_key!]: {
          price_key: source.price_key,
          source_hash: sourceHash,
          revision: "search-test",
          manual: { name: "Eggs Farm pack" },
          ai: {},
          history: [],
        },
      },
    }),
  );
  try {
    const corrected = query("product=eggs&product=chicken");
    assert.deepEqual(
      corrected.search!.terms.map((t) => t.count),
      [2, 0],
    );
    assert.ok(
      corrected.items.some(
        (item) => item.item_id === 4 && item.name === "Eggs Farm pack",
      ),
    );
  } finally {
    fs.unlinkSync(file);
  }
});
