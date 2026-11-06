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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flyer-web-tests-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
process.env.FLYER_DB = path.join(dir, "flyers.db");
process.env.STATSCAN_DB = path.join(dir, "statscan.db");
process.env.BENCHMARK_DB = path.join(dir, "benchmark.db");
const filters = (qs = "") => parseFilters(new URLSearchParams(qs));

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

test("legacy preference migration, URL values and reset", () => {
  localStorage.setItem(
    "flyer:filters:v1",
    "category=produce&sort=unit&unknown=1",
  );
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
