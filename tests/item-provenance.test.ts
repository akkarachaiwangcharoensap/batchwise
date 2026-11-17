import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { getItem, runQuery, parseFilters } from "../lib/query";
import { getDb } from "../lib/db";
import { cacheSet, cacheGet } from "../lib/cache";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "item-provenance-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
Object.assign(process.env, {
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});

test("cards and item pages identify source data, automatic proposals and manual corrections honestly", () => {
  const item = getItem(1)!;
  assert.deepEqual(item.provenance?.manual_fields, []);
  assert.equal(item.provenance?.automatic, null);
  const hash = (
    getDb().prepare("SELECT content_hash FROM items WHERE id=1").get() as {
      content_hash: string;
    }
  ).content_hash;
  const key = createHash("sha256").update(item.category_key!).digest("hex");
  const root = path.join(dir, "state", "enrichment", "item-history");
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, `${key}.json`);
  const at = "2026-11-17T12:00:00+00:00";
  const audit = {
    identity: item.category_key,
    source_hash: hash,
    source_price: item.source_price,
    stage: "validation",
    outcome: "succeeded",
    updated_at: at,
    events: [
      { at, stage: "llm", outcome: "running" },
      { at, stage: "validation", outcome: "succeeded" },
    ],
    result: {
      status: "needs_review",
      extracted_at: at,
      fields: { category: "meat", price_text: "$999" },
      issues: ["Conflicts with source"],
    },
  };
  fs.writeFileSync(file, JSON.stringify(audit));
  const extracted = getItem(1)!;
  assert.equal(extracted.provenance?.automatic?.status, "needs_review");
  assert.equal(extracted.provenance?.history?.length, 2);
  assert.equal(extracted.category, item.category);
  assert.equal(extracted.price, item.price);
  assert.equal(extracted.provenance?.proposal?.fields.price_text, "$999");
  assert.equal("extraction_source_hash" in extracted, false);
  const browse = runQuery(parseFilters(new URLSearchParams("limit=200")));
  const tile = browse.items.find((r) => r.item_id === 1)!;
  assert.equal(tile.provenance?.automatic?.status, "needs_review");
  assert.equal(tile.provenance?.history, undefined);
  assert.equal(tile.provenance?.proposal, undefined);
  cacheSet("provenance", browse);
  assert.equal(
    cacheGet("provenance", browse.meta.datasets?.generation)!.items.find(
      (r) => r.item_id === 1,
    )!.provenance,
    undefined,
  );

  fs.writeFileSync(
    process.env.FLYER_CATEGORY_OVERRIDES!,
    JSON.stringify({
      version: 1,
      entries: [{ key: item.category_key, category: "bakery", updated_at: at }],
      history: [{ key: item.category_key, at, category: "bakery" }],
    }),
  );
  fs.writeFileSync(
    process.env.FLYER_PRICE_OVERRIDES!,
    JSON.stringify({
      version: 1,
      entries: [{ key: item.price_key, price: 5, updated_at: at }],
      history: [{ key: item.price_key, at, price: 5 }],
    }),
  );
  const manual = getItem(1)!;
  assert.deepEqual(manual.provenance?.manual_fields, ["price", "category"]);
  assert.equal(manual.provenance?.automatic?.status, "needs_review");
  assert.equal(
    manual.provenance?.history?.filter((r) => r.method === "manual").length,
    2,
  );
  assert.equal(manual.price, 5);
  assert.equal(manual.category, "bakery");

  fs.writeFileSync(
    file,
    JSON.stringify({ ...audit, stage: "ocr", outcome: "running" }),
  );
  assert.equal(getItem(1)!.provenance?.automatic?.status, "pending");
  fs.mkdirSync(path.join(dir, "state", "jobs"), { recursive: true });
  const jobId = "12345678-1234-1234-1234-123456789abc";
  fs.writeFileSync(
    path.join(dir, "state", "enrichment.active.json"),
    JSON.stringify({ id: jobId }),
  );
  fs.writeFileSync(
    path.join(dir, "state", "jobs", `${jobId}.json`),
    JSON.stringify({
      status: "running",
      pid: process.pid,
      analysis: { current_item: { item_id: 1 } },
    }),
  );
  assert.equal(getItem(1)!.provenance?.automatic?.status, "running");
  fs.writeFileSync(
    path.join(dir, "state", "jobs", `${jobId}.json`),
    JSON.stringify({ status: "cancelled", pid: process.pid }),
  );
  assert.equal(getItem(1)!.provenance?.automatic?.status, "pending");
  fs.writeFileSync(file, JSON.stringify({ ...audit, source_hash: "changed" }));
  assert.equal(getItem(1)!.provenance?.automatic, null);
  fs.writeFileSync(file, "broken json");
  assert.equal(getItem(1)!.provenance?.automatic, null);
});
