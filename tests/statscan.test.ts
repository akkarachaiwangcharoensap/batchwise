import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { getStatscanDb, DbUnavailable } from "../lib/db";
import { statscanCatalog, statscanSeries, statscanPage } from "../lib/statscan";
import { calendarYear } from "../lib/price-trend";
import { observationFlags, usableObservation } from "../lib/statscan-display";
import { GET as productsGET } from "../app/api/statscan/products/route";
import { GET as seriesGET } from "../app/api/statscan/products/[id]/route";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statscan-explorer-"));
process.env.FLYER_DB = path.join(dir, "absent-flyers.db");
process.env.BENCHMARK_DB = path.join(dir, "absent-benchmark.db");
process.env.STATSCAN_DB = path.join(dir, "statscan.db");
function fixture(file: string) {
  const db = new Database(file);
  db.exec(
    fs.readFileSync(
      "grocery_pipeline/statscan/migrations/001_initial.sql",
      "utf8",
    ),
  );
  db.exec(`INSERT INTO ingest_runs(id,started_at,finished_at,status,source_url,source_sha256,pipeline_version,rows_read,rows_inserted,rows_updated,rows_rejected,latest_month,generation_id)
    VALUES(1,'2025-04-01','2025-04-01','ok','https://example.test','test','1',1,1,0,0,'2025-03','generation-a');
    INSERT INTO geographies VALUES('11','ca','Canada','country','CA'),('6','on','Ontario','province','ON'),('12','yt','Whitehorse, Yukon','city','YT');`);
  const product = db.prepare(
    "INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  );
  for (let id = 1; id <= 35; id++)
    product.run(
      String(id),
      id === 1 ? "Apples, per kilogram" : `Milk ${id}, 2 L`,
      id === 1 ? "Apples" : `Milk ${id}`,
      id === 1 ? "kg" : "l",
      id === 1 ? 10 : 20,
      id === 1 ? "per_100g" : "per_100ml",
      "produce",
      "high",
      "source",
      "tokens",
      "",
    );
  const price = db.prepare(
    "INSERT INTO prices VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  function observation(
    id: string,
    geo: string,
    month: string,
    value: number | null,
    status = "",
    comparable = 1,
  ) {
    price.run(
      id,
      geo,
      month,
      value,
      comparable && value != null ? value / 10 : null,
      "Dollars",
      "81",
      "units",
      "0",
      status,
      "",
      "",
      "2",
      `v${id}${geo}`,
      `${geo}.${id}`,
      comparable,
      comparable ? "" : "Withheld source value",
      1,
    );
  }
  observation("1", "11", "2025-01", 4);
  observation("1", "11", "2025-02", 5, "E");
  observation("1", "11", "2025-03", null, "..", 0);
  observation("1", "6", "2025-01", 6);
  observation("1", "6", "2025-02", null, "F", 0);
  observation("1", "6", "2025-03", 7, "x", 0);
  observation("1", "12", "2025-03", 8);
  for (let id = 2; id <= 35; id++) observation(String(id), "11", "2025-03", 4);
  db.close();
}
fixture(process.env.STATSCAN_DB);
after(() => {
  try {
    getStatscanDb().close();
  } catch {
    /* Source may intentionally be missing. */
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("source-only catalog searches literal tokens and package sizes before stable pagination", () => {
  const first = statscanCatalog(new URLSearchParams());
  assert.equal(first.total, 35);
  assert.equal(first.products.length, 25);
  const second = statscanCatalog(new URLSearchParams("offset=25"));
  assert.equal(second.products.length, 10);
  assert.equal(
    new Set([...first.products, ...second.products].map((p) => p.product_id))
      .size,
    35,
  );
  assert.equal(first.geographies[2].kind, "city");
  assert.equal(statscanCatalog(new URLSearchParams("q=L milk 2")).total, 34);
  for (const q of ["%", "_", "' OR 1=1 --"])
    assert.equal(statscanCatalog(new URLSearchParams({ q })).total, 0);
  assert.equal(fs.existsSync(process.env.FLYER_DB!), false);
  assert.equal(fs.existsSync(process.env.BENCHMARK_DB!), false);
  assert.throws(
    () => getStatscanDb().exec("DELETE FROM prices"),
    /readonly|read.only/i,
  );
});

test("exact geography history preserves flags, source evidence, missing months and dated latest values", () => {
  const national = statscanSeries("1", null);
  assert.equal(national.latest?.month, "2025-02");
  assert.equal(national.latest?.status, "E");
  assert.equal(national.source.latestMonth, "2025-03");
  const ontario = statscanSeries("1", "6");
  assert.equal(ontario.latest?.value, 6);
  assert.equal(ontario.history.length, 3);
  assert.equal(ontario.history[2].value, 7);
  assert.equal(usableObservation(ontario.history[2]), false);
  assert.match(observationFlags(national.latest!), /E/);
  assert.equal(statscanSeries("2", "6").history.length, 0);
  assert.equal(
    statscanSeries("1", "12").geography.original_label,
    "Whitehorse, Yukon",
  );
  const calendar = calendarYear(
    ontario.history.map((row) => ({
      month: row.month,
      value: usableObservation(row) ? row.canonical_price : null,
      sourceValue: row.value,
      flags: observationFlags(row),
      reason: row.reason,
    })),
    2025,
    "2025-03",
  );
  assert.equal(calendar[2].sourceValue, 7);
  assert.equal(calendar[2].value, null);
  assert.equal(calendar[2].missingReason, "Withheld source value");
  assert.equal(calendar[3].missingReason, "Not published yet");
});

test("new GET contracts validate parameters and never cache success or error responses", async () => {
  assert.deepEqual(
    statscanPage(new URLSearchParams("limit=999&offset=99999999999")),
    { q: "", limit: 100, offset: 1_000_000_000 },
  );
  for (const query of [
    "limit=0",
    "offset=-1",
    "limit=NaN",
    "offset=1.5",
    `q=${"a".repeat(101)}`,
  ]) {
    const response = productsGET(
      new Request(`http://localhost/api/statscan/products?${query}`),
    );
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  const response = productsGET(
    new Request("http://localhost/api/statscan/products?q=Apples"),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).total, 1);
  for (const [id, geo, status] of [
    ["bad", "6", 400],
    ["999", "6", 404],
    ["1", "no", 400],
    ["1", "999", 404],
  ] as const) {
    const result = await seriesGET(
      new Request(
        `http://localhost/api/statscan/products/${id}?geography=${geo}`,
      ),
      { params: Promise.resolve({ id }) },
    );
    assert.equal(result.status, status);
  }
});

test("atomic replacement reconnects source exploration; empty and unavailable sources are distinct", () => {
  const source = process.env.STATSCAN_DB!;
  const replacement = path.join(dir, "replacement.db");
  fixture(replacement);
  const writer = new Database(replacement);
  writer.exec(
    "UPDATE ingest_runs SET generation_id='generation-b'; DELETE FROM prices;",
  );
  writer.close();
  fs.renameSync(replacement, source);
  assert.equal(
    statscanCatalog(new URLSearchParams()).source.generation,
    "generation-b",
  );
  assert.equal(statscanCatalog(new URLSearchParams()).total, 0);
  assert.deepEqual(statscanCatalog(new URLSearchParams()).geographies, []);
  process.env.STATSCAN_DB = path.join(dir, "missing.db");
  assert.throws(() => statscanCatalog(new URLSearchParams()), DbUnavailable);
  assert.equal(fs.existsSync(process.env.STATSCAN_DB), false);
  process.env.STATSCAN_DB = source;
});
