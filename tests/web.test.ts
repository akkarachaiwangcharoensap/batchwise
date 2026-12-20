import { savedUserFixture } from "./support/user-data";
import {
  readUserValue,
  writeUserValue,
  flushUserData,
} from "../lib/user-data/client";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { parseFilters, runQuery, getItem } from "../lib/query";
import { getDb, datasetPath, benchmarkReady } from "../lib/db";
import {
  authorize,
  refreshMode,
  RequestError,
  rateLimit,
} from "../lib/datasets/security";
import {
  cacheGet,
  cacheSet,
  invalidateResults,
  getLimit,
  setLimit,
} from "../lib/cache";
import { loadPrefs, savePrefs, clearPrefs } from "../lib/prefs";
import { province } from "../lib/benchmark";
import { loadItems } from "../lib/browse-data";
import { choicePricingMode, resolveFlyerPrice } from "../lib/benchmark-display";
import { cartQuantityBasis } from "../lib/cart";
import { compatibleQualifiers } from "../lib/similar";
import { getJob, capabilities, enqueue } from "../lib/datasets/server";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flyer-web-tests-"));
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
const filters = (qs = "") => parseFilters(new URLSearchParams(qs));

test("shared price corrections update all projections, units, benchmark filters and cache generations", async () => {
  const seed = process.env.FLYER_PRICE_OVERRIDES!;
  const before = getItem(2)!,
    generation = runQuery(filters()).meta.datasets!.generation;
  assert.ok(before.benchmark?.benchmark_price);
  try {
    fs.writeFileSync(
      seed,
      JSON.stringify({
        version: 1,
        entries: [
          {
            key: before.price_key,
            price: 8,
            updated_at: new Date().toISOString(),
          },
        ],
      }),
    );
    const item = getItem(2)!;
    assert.equal(item.price, 8);
    assert.equal(item.source_price, 2);
    assert.equal(item.price_basis, "manual");
    assert.equal(item.calc_unit_price, 0.8);
    assert.equal(item.price_display, null);
    assert.ok(item.benchmark);
    assert.equal(item.benchmark.flyer_price, 0.8);
    assert.equal(item.benchmark.percent_difference, 100);
    assert.equal(item.benchmark.status, "above_benchmark");
    assert.notEqual(runQuery(filters()).meta.datasets!.generation, generation);
    assert.ok(
      runQuery(filters("comparison=above_benchmark&limit=200")).items.some(
        (i) => i.item_id === 2,
      ),
    );
    assert.ok(
      !runQuery(filters("comparison=below_benchmark&limit=200")).items.some(
        (i) => i.item_id === 2,
      ),
    );
    const { plannerOffers, cartSnapshot } = await import("../lib/query");
    assert.equal(plannerOffers([], [2], "").saved[0].price, 8);
    assert.equal(cartSnapshot([2], "", "ON").items[0].price, 8);
    assert.equal(
      (
        getDb().prepare("SELECT price FROM items WHERE id=2").get() as {
          price: number;
        }
      ).price,
      2,
    );
  } finally {
    fs.unlinkSync(seed);
  }
  assert.equal(getItem(2)!.price, 2);
});

test("public flyer jobs retain live counts/activity without worker internals or raw matching errors", () => {
  const previous = process.env.PIPELINE_STATE_DIR;
  process.env.PIPELINE_STATE_DIR = path.join(dir, "job-status");
  const id = "11111111-1111-4111-8111-111111111111";
  const jobs = path.join(process.env.PIPELINE_STATE_DIR, "jobs");
  fs.mkdirSync(jobs, { recursive: true });
  const progress = {
    stage: "saved",
    message: "Fixture Store saved",
    current_store: "Fixture Store",
    flyers_fetched: 1,
    items_written: 123,
    items_removed: 0,
    errors: 0,
    updated_at: "2026-11-08T12:00:00Z",
  };
  const file = path.join(jobs, `${id}.json`);
  const job = {
    id,
    dataset: "flyers",
    status: "running",
    stage: "saved",
    message: "Fixture Store saved",
    pid: process.pid,
    started_at: progress.updated_at,
    progress: { ...progress, private_path: "SECRET_INTERNAL_PATH" },
    events: Array.from({ length: 40 }, () => ({
      at: progress.updated_at,
      stage: "saved",
      message: "Saved",
      private_path: "SECRET_INTERNAL_PATH",
    })),
  };
  try {
    fs.writeFileSync(file, JSON.stringify(job));
    const live = getJob(id)!;
    assert.deepEqual(live.progress, progress);
    assert.equal(live.events?.length, 30);
    assert.ok(!JSON.stringify(live).includes("SECRET_INTERNAL_PATH"));
    assert.ok(!("pid" in live));
    assert.equal(live.flyer_result, undefined);
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...job,
        status: "failed",
        message: "SECRET_INTERNAL_PATH",
        result: { flyer_status: "ok", matching_error: "SECRET_INTERNAL_PATH" },
      }),
    );
    assert.match(getJob(id)!.message, /Flyers were saved/);
    assert.deepEqual(getJob(id)!.flyer_result, {
      source_status: "ok",
      comparison_status: "failed",
    });
    assert.ok(!JSON.stringify(getJob(id)).includes("SECRET_INTERNAL_PATH"));
    for (const [result, expected] of [
      [
        { flyer_status: "partial" },
        { source_status: "partial", comparison_status: "not_run" },
      ],
      [
        {
          flyer_status: "ok",
          matching: { private_path: "SECRET_INTERNAL_PATH", changed: false },
        },
        { source_status: "ok", comparison_status: "checked" },
      ],
      [{ flyer_status: "unexpected" }, undefined],
    ] as const) {
      fs.writeFileSync(
        file,
        JSON.stringify({ ...job, status: "done", result }),
      );
      assert.deepEqual(getJob(id)!.flyer_result, expected);
      assert.ok(!JSON.stringify(getJob(id)).includes("SECRET_INTERNAL_PATH"));
    }
  } finally {
    if (previous === undefined) delete process.env.PIPELINE_STATE_DIR;
    else process.env.PIPELINE_STATE_DIR = previous;
  }
});

test("paging fetches only additional offers and restarts safely after a generation change", async (t) => {
  const requests: URLSearchParams[] = [];
  let generation = "first";
  const body = runQuery(filters());
  t.mock.method(globalThis, "fetch", async (input: string) => {
    assert.ok(input.startsWith("/api/items?"));
    const params = new URLSearchParams(input.split("?")[1]);
    requests.push(params);
    const offset = Number(params.get("offset"));
    const count = Number(params.get("limit"));
    return new Response(
      JSON.stringify({
        ...body,
        items: Array.from(
          { length: Math.min(count, 350 - offset) },
          (_, n) => ({ ...body.items[0], item_id: offset + n + 1 }),
        ),
        meta: { ...body.meta, datasets: { ...body.meta.datasets, generation } },
      }),
    );
  });
  const signal = new AbortController().signal;
  const first = await loadItems("q=apple", 48, signal);
  const more = await loadItems("q=apple", 96, signal, first);
  assert.equal(more.items.length, 96);
  assert.equal(requests[1].get("offset"), "48");
  assert.equal(requests[1].get("limit"), "48");
  generation = "second";
  const updated = await loadItems("q=apple", 144, signal, more);
  assert.equal(updated.meta.datasets?.generation, "second");
  assert.equal(updated.items.length, 144);
  assert.equal(requests.at(-1)?.get("offset"), "0");
});

test("saved pricing mode preserves a one-unit package and still accepts legacy choices", () => {
  const choice = {
    productId: "1",
    kind: "exact" as const,
    quantity: "1",
    quantityUnit: "kg",
    generation: "test",
    benchmark: null,
  };
  assert.equal(
    choicePricingMode({ ...choice, pricingMode: "package" }),
    "package",
  );
  assert.equal(
    choicePricingMode({ ...choice, pricingMode: "stored", quantity: "" }),
    "stored",
  );
  assert.equal(choicePricingMode(choice), "rate");
  assert.equal(choicePricingMode({ ...choice, quantity: "2" }), "package");
});

test("other-store comparisons preserve decisive product qualifiers", () => {
  assert.equal(compatibleQualifiers("Milk 1% 2 L", "Milk 2% 2 L"), false);
  assert.equal(compatibleQualifiers("Organic milk 2%", "Milk 2%"), false);
  assert.equal(compatibleQualifiers("Chicken breast", "Chicken thigh"), false);
  assert.equal(compatibleQualifiers("Milk 2% 2 L", "Milk 2% 4 L"), true);
});

test("food browsing excludes explicit non-food phrases while preserving all offers and source categories", () => {
  const db = new Database(process.env.FLYER_DB!);
  const original = db
    .prepare("SELECT name,category FROM items WHERE id=349")
    .get() as { name: string; category: string };
  try {
    db.prepare(
      "UPDATE items SET name='10-Cup rice cooker',category='pantry' WHERE id=349",
    ).run();
    assert.equal(runQuery(filters("q=rice cooker")).total, 0);
    const all = runQuery(filters("q=cooker rice&food=0"));
    assert.equal(all.total, 1);
    assert.equal(all.items[0].category, "pantry");
    assert.equal(runQuery(filters("q=kg apples")).total, 349);
    const rename = db.prepare(
      "UPDATE items SET name=?,category='produce' WHERE id=349",
    );
    for (const [name, expectedFoodCount] of [
      ["ESSOREUSE À SALADE À POMPE SOUPLE PC | PC® PUMP SALAD SPINNER", 0],
      ['Stainless steel 7" milk pan without lid', 0],
      [
        "PC® PRO PERFORMANCE TRI-PLY STAINLESS STEEL SAUCEPAN, 1.89 L (2 QT)",
        0,
      ],
      ["Queen Art Marble Coating Frying Pan/Cast Wok", 0],
      ["CROWN DELUXE COOKIE SHEETS, MUFFIN OR LOAF PANS", 0],
      ["PC® ULTIMATE COOKIE SHEET", 0],
      [
        "CHAUSSETTES POUR FEMMES OU POUR HOMMES | FRUIT OF THE LOOM, EMB. DE 3",
        0,
      ],
      ["Fresh fruit salad", 1],
      ["SKILLET GNOCCHI, 280G - 300G", 1],
      ["KELLOGGS EGGO FROZEN WAFFLES, MINI OR BUTTERMILK PANCAKES", 1],
      ["Pan Seared Haddock", 1],
    ] as const) {
      rename.run(name);
      const query = new URLSearchParams({ q: name }).toString();
      assert.equal(runQuery(filters(query)).total, expectedFoodCount, name);
      assert.equal(runQuery(filters(query + "&food=0")).total, 1, name);
    }
    db.prepare(
      "UPDATE items SET name='',category='uncategorized' WHERE id=349",
    ).run();
    assert.notEqual(runQuery(filters()).items[0].item_id, 349);
    assert.equal(runQuery(filters("offset=349&limit=1")).items[0].item_id, 349);
  } finally {
    db.prepare("UPDATE items SET name=?,category=? WHERE id=349").run(
      original.name,
      original.category,
    );
    db.close();
  }
});

test("stored pricing never uses an editor denominator and cart rate labels preserve offer quantities", () => {
  const item = getItem(2)!;
  assert.equal(
    resolveFlyerPrice({
      item,
      quantity: "1",
      quantityUnit: "lb",
      mode: "stored",
      canonicalUnit: "per_100g",
      safeStoredQuantity: true,
    }).price,
    item.calc_unit_price,
  );
  assert.deepEqual(
    cartQuantityBasis({ ...item, calc_basis: "priced per 100 g" }),
    { label: "g", scale: 100, fractional: true },
  );
  assert.deepEqual(
    cartQuantityBasis({ ...item, calc_basis: "priced per 1 lb" }),
    { label: "lb", scale: 1, fractional: true },
  );
  assert.equal(cartQuantityBasis(item).label, "Packages");
});

test("query validation preserves limits, known enums and escaped searches", () => {
  assert.equal(filters("limit=9999&offset=-99&sort=unsafe").limit, 200);
  assert.equal(filters("limit=0").limit, 60); // existing fallback contract
  assert.equal(filters("offset=-99").offset, 0);
  assert.equal(filters("offset=" + "9".repeat(400)).offset, 1_000_000_000);
  assert.equal(filters("sort=unsafe").sort, "name");
  assert.deepEqual(
    filters("comparison=DROP_TABLE,below_benchmark").comparisons,
    ["below_benchmark"],
  );
  assert.equal(filters("benchmark_confidence=garbage").benchmarkHigh, true);
  assert.equal(
    runQuery(filters("q=%25%27%3B%20DROP%20TABLE%20items%3B--")).total,
    0,
  );
});

test("SQL comparison filters/facets run before pagination; API retains old fields", () => {
  const body = runQuery(filters("comparison=below_benchmark&limit=48"));
  assert.equal(body.total, 350);
  assert.equal(body.items.length, 48);
  assert.equal(body.items[0].benchmark?.geography, "Ontario");
  assert.equal(body.items[0].benchmark?.status, "below_benchmark");
  assert.equal(
    body.facets.comparison?.find((f) => f.value === "below_benchmark")?.count,
    350,
  );
  assert.equal(
    runQuery(filters("province=CA")).items[0].benchmark?.geography,
    "Canada",
  );
  assert.equal(runQuery(filters("province=CA")).total, 350);
  const emptyCategory = runQuery(filters("category=meat"));
  assert.equal(emptyCategory.total, 0);
  assert.equal(
    emptyCategory.facets.categories.find((f) => f.value === "produce")?.count,
    350,
  );
  assert.ok(body.meta.lastRun);
  assert.equal(body.meta.datasets?.matcher?.ready, true);
  const later = runQuery(
    filters("comparison=below_benchmark&offset=200&limit=200"),
  );
  assert.equal(later.items.length, 150);
  assert.notEqual(later.items[0].item_id, body.items[0].item_id);
  assert.equal(
    getItem(body.items[0].item_id)?.benchmark?.product_name,
    "Apples",
  );
});

test("same-month national fallback is explicit", () => {
  // Location must still match the flyer; direct detail comparison can request a different scope.
  const item = getItem(1, "V1A1A1");
  assert.equal(item?.benchmark?.geography, "Canada");
  assert.equal(item?.benchmark?.fallback, true);
  assert.equal(getItem(1, "TotallyInvalid")?.benchmark?.geography, "Ontario");
  assert.equal(province("X0A1A1"), "NU");
  assert.equal(province("X1A1A1"), "NT");
});

class Storage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
    Object.defineProperty(this, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  removeItem(key: string) {
    this.values.delete(key);
    delete (this as unknown as Record<string, unknown>)[key];
  }
}
Object.defineProperty(globalThis, "localStorage", {
  value: new Storage(),
  configurable: true,
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: new Storage(),
  configurable: true,
});

test("database preferences preserve URL values and reset", async () => {
  await savedUserFixture({
    "flyer:filters:v1": "category=produce&sort=unit&unknown=1",
  });
  assert.equal(loadPrefs(), "category=produce&sort=unit");
  savePrefs(
    "comparison=below_benchmark&benchmark_confidence=all&q=apple&limit=240",
  );
  assert.equal(
    loadPrefs(),
    "comparison=below_benchmark&benchmark_confidence=all&q=apple",
  );
  clearPrefs();
  assert.equal(loadPrefs(), "");
});
test("grocery terms restore only from this session, preserve repeated URLs and clear without leaking into durable filters", async () => {
  await savedUserFixture({
    "flyer:filters:v1": "merchant=Metro&product=stale&product_focus=stale",
  });
  assert.equal(loadPrefs(), "merchant=Metro");
  savePrefs(
    "merchant=Metro&product=milk&product=eggs&product_focus=eggs&limit=96&offset=48",
  );
  assert.equal(readUserValue("flyer:filters:v1"), "merchant=Metro");
  assert.equal(
    loadPrefs(),
    "merchant=Metro&product=milk&product=eggs&product_focus=eggs",
  );
  savePrefs("product=");
  assert.equal(loadPrefs(), "product=");
  savePrefs("q=apples");
  assert.equal(loadPrefs(), "q=apples");
  savePrefs("merchant=Metro&product=milk");
  const storage = globalThis.sessionStorage;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() {
      throw new Error("Storage blocked");
    },
  });
  try {
    assert.equal(loadPrefs(), "merchant=Metro");
    assert.doesNotThrow(() => savePrefs("category=produce&product=eggs"));
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: storage,
    });
    clearPrefs();
  }
  assert.equal(loadPrefs(), "");
});

test("cached flyer content withholds comparisons until generation checked; reset preserves loaded count", () => {
  const data = runQuery(filters());
  cacheSet("key", data);
  assert.equal(cacheGet("key")?.items[0].benchmark, null);
  assert.ok(
    cacheGet("key", data.meta.datasets?.generation)?.items[0].benchmark,
  );
  setLimit("filters", 240);
  invalidateResults();
  assert.equal(cacheGet("key"), null);
  assert.equal(getLimit("filters"), 240);
});

test("refresh mode rejects spoofing, cross-origin and invalid credentials", () => {
  delete process.env.PIPELINE_LOCAL_BOUND;
  delete process.env.DATASET_REFRESH_TOKEN;
  delete process.env.DATASET_REFRESH_ENABLED;
  assert.equal(refreshMode(), "disabled");
  assert.throws(
    () => authorize(new Request("http://localhost/api")),
    RequestError,
  );
  process.env.PIPELINE_LOCAL_BOUND = "1";
  authorize(
    new Request("http://localhost/api", {
      headers: { host: "localhost", origin: "http://localhost" },
    }),
  );
  assert.throws(
    () =>
      authorize(
        new Request("http://localhost/api", {
          headers: { host: "localhost", "x-forwarded-for": "198.51.100.1" },
        }),
      ),
    RequestError,
  );
  assert.throws(
    () =>
      authorize(
        new Request("http://localhost/api", {
          headers: { host: "localhost", origin: "https://evil.test" },
        }),
      ),
    RequestError,
  );
  process.env.DATASET_REFRESH_ENABLED = "token";
  process.env.DATASET_REFRESH_TOKEN = "test-only";
  assert.throws(
    () => authorize(new Request("https://example.test/api")),
    RequestError,
  );
  authorize(
    new Request("https://example.test/api", {
      headers: {
        authorization: "Bearer test-only",
        origin: "https://example.test",
      },
    }),
  );
  delete process.env.DATASET_REFRESH_ENABLED;
  delete process.env.DATASET_REFRESH_TOKEN;
  for (let n = 0; n < 5; n++) rateLimit("test");
  assert.throws(() => rateLimit("test"), RequestError);
});

test("atomic replacement reconnects attached files; missing sources preserve browsing", () => {
  const old = getDb();
  const file = datasetPath("benchmark");
  fs.copyFileSync(file, `${file}.replacement`);
  fs.renameSync(`${file}.replacement`, file);
  assert.notEqual(getDb(), old);
  assert.equal(benchmarkReady(), true);
  fs.renameSync(file, `${file}.saved`);
  assert.equal(runQuery(filters()).items[0].benchmark, null);
  assert.equal(runQuery(filters()).total, 350);
  fs.renameSync(`${file}.saved`, file);
  assert.equal(benchmarkReady(), true);
});

test("source changes suppress stale comparisons and connections reject writes", () => {
  assert.throws(() => getDb().exec("UPDATE items SET price=1"));
  const writer = new Database(process.env.FLYER_DB!);
  writer
    .prepare("UPDATE items SET updated_at='2099-01-01 00:00:00' WHERE id=1")
    .run();
  writer.close();
  assert.equal(benchmarkReady(), false);
  assert.equal(runQuery(filters()).items[0].benchmark, null);
});

test("series display uses published mass, volume, package and count quantities", async () => {
  const { seriesBasis, displayedPrice, explicitUnitPrice } =
    await import("../lib/benchmark-display");
  assert.equal(
    displayedPrice(0.75, seriesBasis("per_100g", 10, "kg")),
    "$7.50 per kg",
  );
  assert.equal(
    displayedPrice(0.5, seriesBasis("per_100g", 4.54, "g")),
    "$2.27 per 454 g",
  );
  assert.equal(
    displayedPrice(0.25, seriesBasis("per_100ml", 20, "l")),
    "$5.00 per 2 L",
  );
  assert.equal(
    displayedPrice(0.4, seriesBasis("per_each", 12, "dozen")),
    "$4.80 per dozen",
  );
  assert.equal(explicitUnitPrice(10, 2, "kg", "per_100g"), 0.5);
  assert.equal(explicitUnitPrice(4.98, 1, "100g", "per_100g"), 4.98);
  assert.equal(explicitUnitPrice(4.98, 1, "100mL", "per_100ml"), 4.98);
  assert.equal(explicitUnitPrice(10, 2, "L", "per_100g"), null);
  assert.equal(explicitUnitPrice(10, 0, "kg", "per_100g"), null);
  assert.equal(explicitUnitPrice(10, 1e-320, "g", "per_100g"), null);
});

test("per-item lookup exposes published units and works independently of match availability", async () => {
  const { lookupBenchmark } = await import("../lib/benchmark-lookup");
  const item = getItem(2)!;
  const lookup = lookupBenchmark(item, "21", "")!;
  assert.equal(lookup.selected?.source_unit, "kg");
  assert.equal(lookup.selected?.unit_quantity, 10);
  assert.equal(lookup.observation?.value, 4);
  assert.equal(lookup.observation?.geography, "Ontario");
  assert.equal(
    lookupBenchmark(item, "21", "V1A1A1")?.observation?.geography,
    "Canada",
  );
  assert.equal(lookupBenchmark(item, null, "")?.selected, null);
});

test("explicit reference province changes prices/history without filtering flyer stores", async () => {
  const { lookupBenchmark } = await import("../lib/benchmark-lookup");
  const item = getItem(2)!;
  const on = lookupBenchmark(item, "21", "", "ON")!;
  const ca = lookupBenchmark(item, "21", "", "CA")!;
  assert.equal(on.observation?.value, 4);
  assert.equal(ca.observation?.value, 4.5);
  assert.equal(on.history.find((p) => p.value != null)?.value, 0.4);
  assert.equal(ca.history.find((p) => p.value != null)?.value, 0.45);
  assert.equal(filters("province=invalid").province, "");
  assert.equal(filters("province=QC").province, "QC");
});

test("pound/kilogram price conversions use the entire price and invert the quantity factor", async () => {
  const {
    convertMassPrice,
    explicitUnitPrice,
    massDisplayBasis,
    displayedPrice,
  } = await import("../lib/benchmark-display");
  const perKg = convertMassPrice(4.98, "lb", "kg")!;
  assert.ok(Math.abs(perKg - 10.979020656806904) < 1e-10);
  assert.equal(perKg.toFixed(2), "10.98");
  assert.ok(Math.abs(convertMassPrice(perKg, "kg", "lb")! - 4.98) < 1e-10);
  assert.equal(convertMassPrice(10, "kg", "lb")?.toFixed(2), "4.54");
  const canonical = explicitUnitPrice(4.98, 1, "lb", "per_100g")!;
  assert.equal(
    displayedPrice(
      canonical,
      massDisplayBasis("kg", "per_100g", { factor: 10, label: "per kg" }),
    ),
    "$10.98 per kg",
  );
  assert.equal(
    displayedPrice(
      canonical,
      massDisplayBasis("lb", "per_100g", { factor: 10, label: "per kg" }),
    ),
    "$4.98 per lb",
  );
  assert.equal(explicitUnitPrice(4.98, 1, "lb", "per_100ml"), null);
});

test("calendar trends show January to December, preserving gaps and unpublished months", async () => {
  const { calendarYear, trendYears } = await import("../lib/price-trend");
  const history = [
    { month: "2026-01", value: 1, flags: "" },
    { month: "2026-03", value: 2, flags: "" },
    { month: "2025-12", value: 3, flags: "" },
  ];
  assert.deepEqual(trendYears(history), [2026, 2025]);
  const points = calendarYear(history, 2026);
  assert.equal(points.length, 12);
  assert.equal(points[0].month, "2026-01");
  assert.equal(points[11].month, "2026-12");
  assert.equal(points[1].value, null);
  assert.equal(points[1].missingReason, "No published price");
  assert.equal(points[3].missingReason, "Not published yet");
  assert.equal(points[2].value, 2);
});

test("shopping quotes round packages, preserve rates, and exclude unsafe deals", async () => {
  const { quote, pricePer, dateOnly, isDay } = await import("../lib/planner");
  const base = {
    ...getItem(2)!,
    price: 5,
    original_price: 7,
    calc_unit_price: 1,
    calc_unit: "per_100g" as const,
    calc_basis: "package size '500g'",
    name: "Apples 500g",
    valid_from: "2026-01-01T00:00:00Z",
    valid_to: "2026-12-31T23:59:59Z",
  };
  const q = quote(base, { amount: 1, unit: "kg" }, "2026-06-01");
  assert.equal(q.cost, 10);
  assert.equal(q.offers, 2);
  assert.equal(q.savings, 4);
  assert.equal(
    quote(
      {
        ...base,
        price: 8,
        calc_unit_price: 0.8,
        name: "Apples 2 x 500g",
        calc_basis: "package size '2 x 500g'",
      },
      { amount: 1, unit: "kg" },
      "2026-06-01",
    ).cost,
    8,
  );
  const rate = {
    ...base,
    price: 4.98,
    calc_unit_price: 4.98 / 4.5359237,
    post_price_text: "lb",
    calc_basis: "priced per 1 lb",
  };
  assert.ok(Math.abs(pricePer(rate, "kg")! - 10.9790206568) < 1e-8);
  assert.equal(
    quote(rate, { amount: 1, unit: "kg" }, "2026-06-01").cost,
    10.98,
  );
  assert.equal(
    quote(
      { ...base, sale_story: "limit 1" },
      { amount: 1, unit: "kg" },
      "2026-06-01",
    ).cost,
    null,
  );
  assert.equal(
    quote(
      { ...base, sale_story: "buy 2 get 1 free" },
      { amount: 1, unit: "offer" },
      "2026-06-01",
    ).cost,
    null,
  );
  assert.equal(
    quote(
      { ...base, post_price_text: "with PC Optimum card" },
      { amount: 1, unit: "offer" },
      "2026-06-01",
    ).cost,
    null,
  );
  assert.equal(
    quote(
      { ...base, pre_price_text: "2/" },
      { amount: 1, unit: "offer" },
      "2026-06-01",
    ).cost,
    5,
  );
  assert.equal(quote(base, { amount: 1, unit: "L" }, "2026-06-01").cost, null);
  assert.equal(quote(base, { amount: 1, unit: "kg" }, "2027-01-01").cost, null);
  assert.equal(isDay("2026-99-44"), false);
  assert.equal(isDay("2026-02-30"), false);
  assert.equal(dateOnly("bad-date"), null);
});

test("shopping state validates persistence and watches do not invent price history", async () => {
  const { EMPTY_PLAN, parsePlan, addDeal, watchDeal, watchMatches } =
    await import("../lib/planner");
  const item = getItem(2)!;
  const p = addDeal(EMPTY_PLAN, item);
  assert.equal(
    parsePlan(JSON.stringify(p)).lists[0].entries[0].deal?.merchant,
    item.merchant,
  );
  assert.equal(addDeal(p, item).lists[0].entries[0].amount, 2);
  assert.throws(() => parsePlan(JSON.stringify({ ...p, version: 99 })));
  assert.throws(() =>
    parsePlan(
      JSON.stringify({
        ...p,
        lists: [
          {
            ...p.lists[0],
            entries: [{ ...p.lists[0].entries[0], unit: "__proto__" }],
          },
        ],
      }),
    ),
  );
  const w = watchDeal(p, item).watches[0];
  assert.equal(watchMatches({ ...w, target: 1, unit: "kg" }, item), false);
  assert.equal(watchMatches({ ...w, target: 3, unit: "kg" }, item), true);
  assert.equal(watchMatches({ ...w, percentOff: 30 }, item), false); // No stated original price.
  assert.equal(watchMatches({ ...w, paused: true }, item), false);
  assert.equal(watchMatches({ ...w, target: null, unit: "L" }, item), false);
  assert.equal(watchMatches(w, { ...item, price: null }), false);
});

test("complete baskets compare stores without treating missing items as free", async () => {
  const { basketOptions } = await import("../lib/planner");
  const item = getItem(2)!;
  const a = {
    ...item,
    item_id: 800,
    merchant: "A",
    price: 3,
    original_price: null,
  };
  const b = {
    ...item,
    item_id: 801,
    merchant: "B",
    price: 2,
    original_price: null,
  };
  const c = {
    ...item,
    item_id: 802,
    merchant: "A",
    price: 4,
    original_price: null,
  };
  const d = {
    ...item,
    item_id: 803,
    merchant: "B",
    price: 6,
    original_price: null,
  };
  const entries = [
    {
      id: "one",
      name: "one",
      query: "one",
      amount: 1,
      unit: "offer" as const,
      checked: false,
      deal: null,
    },
    {
      id: "two",
      name: "two",
      query: "two",
      amount: 1,
      unit: "offer" as const,
      checked: false,
      deal: null,
    },
  ];
  const q = basketOptions(
    entries,
    { one: [a, b], two: [c, d] },
    new Date().toISOString().slice(0, 10),
  );
  assert.equal(q.splitTotal, 6);
  assert.equal(q.single[0].store, "A");
  assert.equal(q.single[0].total, 7);
  assert.equal(
    basketOptions(
      entries,
      { one: [a], two: [] },
      new Date().toISOString().slice(0, 10),
    ).complete,
    false,
  );
});

test("planner searches are read-only, bounded and expose saved prices independently of match snapshots", async () => {
  const { plannerOffers } = await import("../lib/query");
  const q = plannerOffers(
    [
      {
        key: "apples",
        query: "Apples",
        kind: "product",
        store: "Fixture Store",
      },
    ],
    [2],
    "K1N7K8",
  );
  assert.ok(q.results.apples.items.length > 0);
  assert.equal(q.saved[0].item_id, 2);
  assert.equal(q.results.apples.items[0].benchmark, null);
  assert.equal(
    plannerOffers(
      [
        {
          key: "injection",
          query: "%'; DROP TABLE items;--",
          kind: "product",
          store: "",
        },
      ],
      [],
      "",
    ).results.injection.items.length,
    0,
  );
});

test("alternative packages preserve requested weight and combined limits", async () => {
  const { comparisonNeed, basketOptions, combinedLimitExceeded, quote } =
    await import("../lib/planner");
  const base = {
    ...getItem(2)!,
    price: 4.97,
    original_price: null,
    name: "Apples 1kg",
    calc_basis: "package size '1kg'",
    calc_unit_price: 0.497,
    calc_unit: "per_100g" as const,
  };
  const entry = {
    id: "size",
    name: base.name,
    query: "apples",
    amount: 1,
    unit: "offer" as const,
    checked: false,
    deal: base,
  };
  const eggs = {
    ...base,
    name: "Eggs 12ct",
    price: 5,
    calc_unit: "per_each" as const,
    calc_unit_price: 0.4167,
    calc_basis: "count '12ct'",
  };
  assert.equal(quote(eggs, { amount: 12, unit: "each" }).cost, 5);
  assert.deepEqual(comparisonNeed(entry), { amount: 1, unit: "kg" });
  const small = {
    ...base,
    item_id: 900,
    price: 2.99,
    name: "Apples 500g",
    calc_basis: "package size '500g'",
    calc_unit_price: 0.598,
  };
  const large = {
    ...base,
    item_id: 901,
    price: 4,
    name: "Apples 2 x 500g",
    calc_basis: "package size '2 x 500g'",
    calc_unit_price: 0.4,
  };
  assert.equal(quote(small, comparisonNeed(entry)).cost, 5.98);
  assert.equal(
    basketOptions(
      [entry],
      { size: [small, large] },
      new Date().toISOString().slice(0, 10),
    ).split[0].item.item_id,
    901,
  );
  const rounded = {
    ...base,
    price: 4.97,
    calc_unit_price: 0.1096,
    name: "Apples 10lb",
    calc_basis: "package size '10lb'",
  };
  assert.ok(
    Math.abs(comparisonNeed({ ...entry, deal: rounded }).amount - 4.5359237) <
      1e-10,
  );
  const limited = { ...large, sale_story: "limit: 4" };
  assert.equal(
    combinedLimitExceeded([
      { item: limited, offers: 3 },
      { item: limited, offers: 2 },
    ]),
    true,
  );
});

test("shopping plan database store preserves damaged state", async () => {
  const { PLANNER_KEY, EMPTY_PLAN } = await import("../lib/planner");
  const { updatePlanner } = await import("../lib/planner-store");
  await savedUserFixture({ [PLANNER_KEY]: JSON.stringify(EMPTY_PLAN) });
  assert.equal(
    updatePlanner((p) => ({
      ...p,
      lists: p.lists.map((l) => ({ ...l, name: "Party" })),
    })),
    true,
  );
  await flushUserData();
  assert.equal(JSON.parse(readUserValue(PLANNER_KEY)!).lists[0].name, "Party");
  await savedUserFixture({ [PLANNER_KEY]: '{"version":999}' });
  assert.equal(
    updatePlanner(() => EMPTY_PLAN),
    false,
  );
  assert.equal(readUserValue(PLANNER_KEY), '{"version":999}');
  await savedUserFixture();
});

test("cart membership toggles across old lists without deleting watch or completed data", async () => {
  const { EMPTY_PLAN, addDeal } = await import("../lib/planner");
  const {
    cartIds,
    toggleCartItem,
    removeCartItem,
    removedEntries,
    restoreCartItem,
    setCartAmount,
  } = await import("../lib/cart");
  const item = getItem(2)!;
  const p = addDeal(EMPTY_PLAN, item);
  const old = {
    ...p,
    lists: [
      ...p.lists,
      {
        id: "party",
        name: "Party",
        shoppingDay: "",
        entries: [
          { ...p.lists[0].entries[0], id: "other" },
          { ...p.lists[0].entries[0], id: "bought", checked: true },
        ],
      },
    ],
  };
  assert.deepEqual(cartIds(old), [2]);
  const removed = removedEntries(old, 2),
    off = toggleCartItem(old, item);
  assert.deepEqual(cartIds(off), []);
  assert.equal(off.lists[1].entries.length, 1);
  assert.deepEqual(off.watches, old.watches);
  assert.deepEqual(cartIds(toggleCartItem(off, item)), [2]);
  assert.deepEqual(restoreCartItem(off, removed), old);
  assert.deepEqual(cartIds(removeCartItem(old, 2)), []);
  const resized = setCartAmount(old, item, 3);
  const twoItems = addDeal(p, { ...item, item_id: 44 });
  assert.deepEqual(cartIds(setCartAmount(twoItems, item, 3)), [2, 44]);
  assert.equal(
    resized.lists
      .flatMap((l) => l.entries)
      .filter((e) => !e.checked && e.deal?.item_id === 2).length,
    1,
  );
  assert.equal(resized.lists[0].entries[0].amount, 3);
});

test("cart combines reliable legacy quantities and keeps unknown quantities explicit", async () => {
  const { EMPTY_PLAN } = await import("../lib/planner");
  const { cartRows } = await import("../lib/cart");
  const item = {
    ...getItem(2)!,
    price: 5,
    name: "Apples 500g",
    calc_unit_price: 1,
    calc_basis: "package size '500g'",
  };
  const entry = {
    id: "old",
    name: item.name,
    query: "apples",
    amount: 1,
    unit: "kg" as const,
    checked: false,
    deal: item,
  };
  const p = {
    ...EMPTY_PLAN,
    lists: [{ ...EMPTY_PLAN.lists[0], entries: [entry] }],
  };
  assert.equal(cartRows(p)[0].amount, 2);
  assert.equal(
    cartRows({
      ...p,
      lists: [
        {
          ...p.lists[0],
          entries: [{ ...entry, deal: { ...item, calc_unit_price: null } }],
        },
      ],
    })[0].amount,
    null,
  );
});

test("cart batch preserves source freshness and returns region context", async () => {
  const { cartSnapshot } = await import("../lib/query");
  const body = cartSnapshot([2], "K1N7K8", "ON");
  assert.equal(body.items[0].item_id, 2);
  assert.equal(body.scopes[2], "ON");
  assert.ok(body.generation);
  // Earlier source-change test invalidated matching; the cart must not recover a stale comparison.
  assert.equal(body.items[0].benchmark, null);
  assert.deepEqual(cartSnapshot([], "", "").items, []);
  assert.throws(() => getDb().exec("DELETE FROM items"));
});

test("cart personal references require matching evidence, generation and geography", async () => {
  const { cartBenchmark } = await import("../lib/cart");
  const { choiceKey } = await import("../lib/benchmark-display");
  const item = getItem(2)!;
  const key = choiceKey(item),
    b = {
      product_id: "21",
      product_name: "Apples",
      geography: "Ontario",
      reference_month: "2026-09",
      benchmark_price: 0.4,
      flyer_price: 0.2,
      requested_scope: "ON",
    };
  writeUserValue(
    key,
    JSON.stringify({
      productId: "21",
      kind: "approximate",
      quantity: "1",
      quantityUnit: "kg",
      generation: "valid",
      benchmark: b,
    }),
  );
  assert.equal(cartBenchmark(item, "valid", "ON")?.product_id, "21");
  assert.equal(cartBenchmark(item, "new-source", "ON"), null);
  assert.equal(cartBenchmark(item, "valid", "CA"), null);
  assert.equal(
    cartBenchmark({ ...item, price: item.price! + 1 }, "valid", "ON"),
    null,
  );
  writeUserValue(key, null);
  await flushUserData();
});

test("default per-unit pricing resolves one unit without an input change event", async () => {
  const { resolveFlyerPrice, initialPriceUnit, displayedPrice } =
    await import("../lib/benchmark-display");
  const item = { price: 4.98, calc_unit: null, calc_unit_price: null };
  const missing = {
    item,
    quantity: "",
    quantityUnit: "lb",
    mode: "rate" as const,
    canonicalUnit: "per_100g",
    safeStoredQuantity: false,
  };
  const resolved = resolveFlyerPrice(missing);
  assert.equal(resolved.quantity, "1");
  assert.equal(resolved.unit, "lb");
  assert.equal(resolved.from, "default");
  assert.equal(
    displayedPrice(resolved.price, { factor: 10, label: "per kg" }),
    "$10.98 per kg",
  );
  assert.ok(
    Math.abs(
      resolveFlyerPrice({ ...missing, quantityUnit: "kg" }).price! - 0.498,
    ) < 1e-12,
  );
  assert.equal(resolveFlyerPrice({ ...missing, mode: "package" }).price, null);
  assert.equal(
    resolveFlyerPrice({ ...missing, item: { ...item, price: null } }).price,
    null,
  );
  assert.equal(
    initialPriceUnit({ calc_basis: null, post_price_text: "/lb" }),
    "lb",
  );
  assert.equal(
    initialPriceUnit({ calc_basis: null, post_price_text: null }),
    "lb",
  );
  assert.equal(
    initialPriceUnit({ calc_basis: "priced per 1 kg", post_price_text: null }),
    "kg",
  );
  assert.equal(
    initialPriceUnit({ calc_basis: null, post_price_text: "per 100 g" }),
    "100g",
  );
  assert.equal(
    initialPriceUnit({ calc_basis: "priced per 1 lbs", post_price_text: null }),
    "lb",
  );
  const pack = resolveFlyerPrice({
    ...missing,
    item: { price: 4.98, calc_unit: "per_100g", calc_unit_price: 0.2196 },
    quantityUnit: "kg",
    safeStoredQuantity: true,
  });
  assert.equal(pack.price, 0.2196);
  assert.equal(pack.from, "stored"); // Default mode must preserve a reliable package calculation.
  assert.equal(
    resolveFlyerPrice({
      ...missing,
      item: { price: 4.98, calc_unit: "per_100g", calc_unit_price: 0.2196 },
      canonicalUnit: "per_100ml",
      safeStoredQuantity: true,
    }).price,
    null,
  );
  assert.equal(
    resolveFlyerPrice({
      ...missing,
      quantityUnit: "kg",
      canonicalUnit: "per_100ml",
    }).unit,
    "L",
  );
  assert.equal(
    resolveFlyerPrice({
      ...missing,
      quantity: "2",
      quantityUnit: "kg",
      canonicalUnit: "per_100ml",
    }).price,
    null,
  ); // An explicit incompatible input is not reinterpreted.
});

test("cart availability distinguishes older flyers, future offers, missing rows and failed verification", async () => {
  const { cartOfferStatus } = await import("../lib/cart");
  const now = Date.parse("2026-11-09T12:00:00Z");
  const item = {
    ...getItem(2)!,
    valid_from: "2026-11-01T00:00:00Z",
    valid_to: "2026-11-12T23:59:59Z",
    is_current: true,
  };
  assert.equal(cartOfferStatus(item, item, true, now), null);
  assert.match(
    cartOfferStatus(
      { ...item, valid_to: "2026-11-08T23:59:59Z" },
      undefined,
      false,
      now,
    )!,
    /Expired offer.*older flyer/,
  );
  assert.match(
    cartOfferStatus(
      { ...item, valid_from: "2026-11-10T00:00:00Z" },
      item,
      true,
      now,
    )!,
    /Upcoming offer/,
  );
  assert.match(
    cartOfferStatus(item, undefined, true, now)!,
    /no longer in the data/,
  );
  assert.match(cartOfferStatus(item, item, false, now)!, /unverified/);
  assert.match(
    cartOfferStatus(item, { ...item, is_current: false }, true, now)!,
    /Inactive offer/,
  );
  assert.equal(
    cartOfferStatus(item, item, true, Date.parse(item.valid_to)),
    null,
  );
});

test("watchlist matching rejects different sizes, brands, terms and unknown identity", async () => {
  const { sameProduct, activeOffer } = await import("../lib/watchlist");
  const item = {
    ...getItem(2)!,
    brand: "Orchard",
    calc_basis: "package size '1 kg'",
    storage: "fresh" as const,
  };
  assert.equal(sameProduct(item, { ...item, item_id: 999, price: 3 }), true);
  for (const patch of [
    { brand: "Other" },
    { brand: null },
    { calc_basis: "package size '2 kg'" },
    { storage: "frozen" },
    { post_price_text: "Members only" },
    { name: "Organic apples" },
  ])
    assert.equal(
      sameProduct(item, { ...item, ...patch } as typeof item),
      false,
    );
  assert.equal(
    activeOffer(
      { ...item, valid_from: "2026-11-01", valid_to: "2026-11-10" },
      "2026-11-10",
    ),
    true,
  );
  assert.equal(activeOffer({ ...item, valid_to: null }), false);
});

test("deleting a watchlist group retains completed items and old watch rules", async () => {
  const { EMPTY_PLAN, addDeal, parsePlan } = await import("../lib/planner");
  const { deleteGroup, watchIds } = await import("../lib/watchlist");
  const p = addDeal(EMPTY_PLAN, getItem(2)!);
  p.lists[0].entries[0].checked = true;
  p.lists.push({
    id: "other",
    name: "Essentials",
    shoppingDay: "",
    entries: [],
  });
  const next = deleteGroup(p, "weekly");
  assert.equal(next.lists[0].entries[0].checked, true);
  assert.deepEqual(watchIds(next), [2]);
  assert.equal(parsePlan(JSON.stringify(next)).activeList, "other");
  assert.equal(p.lists.length, 2);
});

test("watchlist calculations reuse corrected package and rate quantities without cached reference prices", async () => {
  const { watchPricing } = await import("../lib/watchlist-pricing");
  const item = { ...getItem(2)!, price: 4.98, calc_unit_price: 99 };
  const choice = {
    productId: "1",
    kind: "exact" as const,
    quantity: "1",
    quantityUnit: "lb",
    generation: "old-generation",
    benchmark: null,
    pricingMode: "rate" as const,
  };
  const rate = watchPricing(item, { amount: 2, unit: "lb" }, choice);
  assert.equal(rate.total, 9.96);
  assert.equal(rate.per, "$10.98 per kg");
  assert.equal(rate.personal, true);
  const pack = watchPricing(
    { ...item, price: 4 },
    { amount: 3, unit: "kg" },
    { ...choice, pricingMode: "package", quantity: "2", quantityUnit: "kg" },
  );
  assert.equal(pack.total, 8); // Two whole 2 kg packages cover 3 kg.
  assert.match(pack.calculation, /2 flyer offers × \$4.00 = \$8.00/);
  assert.equal(
    watchPricing(item, { amount: 1, unit: "L" }, choice).total,
    null,
  );
  assert.equal(
    watchPricing(
      { ...item, post_price_text: "Members only" },
      { amount: 1, unit: "offer" },
      choice,
    ).total,
    null,
  );
});

test("saving to a chosen group preserves active group, other memberships and completed entries", async () => {
  const { EMPTY_PLAN } = await import("../lib/planner");
  const { saveToGroup, sameSavedOffer } = await import("../lib/watchlist");
  const p = {
    ...EMPTY_PLAN,
    lists: [
      { ...EMPTY_PLAN.lists[0], entries: [] },
      { id: "stock", name: "Stock up", shoppingDay: "", entries: [] },
    ],
  };
  const item = getItem(2)!;
  const next = saveToGroup(p, item, "stock");
  assert.equal(next.activeList, "weekly");
  assert.equal(next.lists[0].entries.length, 0);
  assert.equal(next.lists[1].entries.length, 1);
  next.lists[1].entries[0].checked = true;
  assert.equal(saveToGroup(next, item, "stock").lists[1].entries.length, 1);
  assert.equal(
    sameSavedOffer(item, {
      ...item,
      calc_basis: "corrected locally",
      calc_unit_price: 2,
      description: "Corrected details",
    }),
    true,
  );
  assert.equal(
    sameSavedOffer(item, { ...item, name: "Different product" }),
    false,
  );
});

test("dataset overview reports measured storage and bounded recorded history without exposing paths", async () => {
  const { getDatasetStatus } = await import("../lib/datasets/server");
  const before = fs.readFileSync(process.env.FLYER_DB!);
  const status = await getDatasetStatus();
  assert.ok(status.overview);
  assert.equal(status.overview.storage.length, 3);
  const flyer = status.overview.storage.find((entry) => entry.id === "flyers")!;
  assert.ok(flyer.bytes! >= before.byteLength);
  assert.ok(status.overview.flyerUpdates.length <= 8);
  const rows = getDb()
    .prepare(
      "SELECT id,started_at,finished_at,status,items_written,error_count FROM fetch_runs ORDER BY id DESC LIMIT 8",
    )
    .all();
  assert.deepEqual(
    status.overview.flyerUpdates.map(
      ({
        remaining_items,
        remaining_flyers,
        dependent_comparisons,
        ...run
      }) => {
        assert.ok(Number.isSafeInteger(dependent_comparisons));
        assert.ok(Number.isSafeInteger(remaining_items));
        assert.ok(Number.isSafeInteger(remaining_flyers));
        return run;
      },
    ),
    rows,
  );
  assert.equal(
    JSON.stringify(status.overview).includes(process.env.FLYER_DB!),
    false,
  );
  assert.deepEqual(fs.readFileSync(process.env.FLYER_DB!), before);
});

test("data deletion previews and confirmations have separate budgets from refresh", () => {
  const preview = { limit: 120, message: "Too many data deletion requests." };
  const confirm = { limit: 60, message: "Too many data deletion requests." };
  for (let index = 0; index < 60; index++) {
    rateLimit("removal-test:preview", preview);
    rateLimit("removal-test:confirm", confirm);
  }
  assert.throws(
    () => rateLimit("removal-test:confirm", confirm),
    (error: unknown) => {
      assert.ok(error instanceof RequestError);
      assert.equal(error.status, 429);
      assert.match(error.message, /data deletion/);
      assert.ok(error.retryAfter! > 0 && error.retryAfter! <= 60);
      return true;
    },
  );
  rateLimit("removal-test:preview", preview);
  for (let index = 0; index < 5; index++) rateLimit("removal-test:refresh");
  assert.throws(() => rateLimit("removal-test:refresh"), RequestError);
});

test("removing the latest comparison build does not promote earlier history or expose stale results", async () => {
  const { currentBuild } = await import("../lib/db");
  const { getDatasetStatus } = await import("../lib/datasets/server");
  const db = new Database(process.env.BENCHMARK_DB!);
  const columns = (
    db.prepare("PRAGMA table_info(build_runs)").all() as { name: string }[]
  ).map((column) => column.name);
  db.prepare(
    `INSERT INTO build_runs (${columns.join(",")}) SELECT ${columns.map((column) => (column === "id" ? "-1" : column)).join(",")} FROM build_runs ORDER BY id DESC LIMIT 1`,
  ).run();
  const id = (
    db.prepare("SELECT MAX(id) AS id FROM build_runs").get() as { id: number }
  ).id;
  db.close();
  const invoke = (fingerprint: string | null) =>
    JSON.parse(
      execFileSync(
        path.resolve(".venv/bin/python"),
        ["-m", "grocery_pipeline.data_removal"],
        {
          input: JSON.stringify({
            target: { dataset: "matcher", id },
            fingerprint,
          }),
          env: { ...process.env, PIPELINE_STATE_DIR: path.join(dir, "state") },
          encoding: "utf8",
        },
      ),
    );
  const preview = invoke(null);
  assert.ok(preview.comparisons > 0);
  assert.equal(invoke(preview.fingerprint).removed, true);
  assert.equal(currentBuild(), null);
  const status = await getDatasetStatus();
  assert.equal(status.datasets.matcher, null);
  assert.ok(status.overview!.comparisonUpdates!.some((run) => run.id === -1));
  assert.ok(!status.overview!.comparisonUpdates!.some((run) => run.id === id));
  assert.ok(runQuery(filters()).items.every((item) => item.benchmark === null));
});

test("flyer capability accepts explicit postal locations without server defaults", () => {
  const keys = [
    "FLYER_REFRESH_ENABLED",
    "FLYER_LOCATIONS",
    "PIPELINE_LOCAL_BOUND",
    "DATASET_REFRESH_ENABLED",
  ] as const;
  const previous = keys.map((key) => process.env[key]);
  try {
    process.env.PIPELINE_LOCAL_BOUND = "1";
    process.env.DATASET_REFRESH_ENABLED = "local";
    process.env.FLYER_REFRESH_ENABLED = "1";
    delete process.env.FLYER_LOCATIONS;
    assert.equal(capabilities().enabled, true);
    assert.equal(capabilities().flyers, false);
    assert.equal(capabilities().flyersPostal, true);
    assert.throws(
      () => enqueue("flyers", false),
      /postal code or server-configured location/,
    );
    assert.throws(
      () => enqueue("flyers", false, "invalid"),
      /valid Canadian postal code/,
    );
    process.env.FLYER_REFRESH_ENABLED = "0";
    assert.equal(capabilities().flyersPostal, false);
    assert.throws(() => enqueue("flyers", false, "K1A0B1"), /explicit opt-in/);
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});
