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
