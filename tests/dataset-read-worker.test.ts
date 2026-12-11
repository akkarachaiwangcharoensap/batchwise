import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDatasetQueries } from "../lib/datasets/read-queries";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dataset-worker-"));
process.env.FLYER_DB = path.join(directory, "flyers.db");
process.env.STATSCAN_DB = path.join(directory, "absent-statscan.db");
process.env.BENCHMARK_DB = path.join(directory, "absent-benchmark.db");
const db = new Database(process.env.FLYER_DB);
db.exec(
  "CREATE TABLE retained(value TEXT); INSERT INTO retained VALUES ('saved')",
);
db.close();

test("slow history SQL leaves the request event loop responsive", async () => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  try {
    const result = await readDatasetQueries({
      history: `WITH RECURSIVE numbers(n) AS (
        VALUES(1) UNION ALL SELECT n+1 FROM numbers WHERE n<2000000
      ) SELECT SUM(n) AS total FROM numbers`,
      skipped: undefined,
    });
    assert.equal(result.history[0].total, 2_000_001_000_000);
    assert.deepEqual(result.skipped, []);
    assert.ok(ticks >= 3, "HTTP controls must remain runnable during the scan");
  } finally {
    clearInterval(timer);
  }
});

test("history workers reject writes and release their connections on error", async () => {
  await assert.rejects(
    readDatasetQueries({ bad: "DELETE FROM retained RETURNING value" }),
    /readonly/i,
  );
  assert.deepEqual(
    await readDatasetQueries({ saved: "SELECT value FROM retained" }),
    { saved: [{ value: "saved" }] },
  );
  assert.equal(fs.existsSync(process.env.STATSCAN_DB!), false);
  assert.equal(fs.existsSync(process.env.BENCHMARK_DB!), false);
});
