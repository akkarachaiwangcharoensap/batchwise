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

test("clearing item activity hides listed manual events while keeping price, suggestions and new activity", () => {
  const item = getItem(2)!;
  const hash = (
    getDb().prepare("SELECT content_hash FROM items WHERE id=2").get() as {
      content_hash: string;
    }
  ).content_hash;
  const root = path.join(dir, "state", "enrichment", "item-history");
  const file = path.join(
    root,
    createHash("sha256").update(item.category_key!).digest("hex") + ".json",
  );
  const at = "2099-01-01T00:00:00Z";
  const result = {
    status: "checks_passed",
    fields: { product: item.name, category: "produce" },
    issues: [],
    extracted_at: at,
  };
  fs.writeFileSync(
    file,
    JSON.stringify({
      identity: item.category_key,
      source_hash: hash,
      source_price: item.source_price,
      stage: "validation",
      outcome: "succeeded",
      updated_at: at,
      events: [{ at, stage: "llm", outcome: "succeeded" }],
      result,
    }),
  );
  fs.writeFileSync(
    process.env.FLYER_PRICE_OVERRIDES!,
    JSON.stringify({
      version: 1,
      entries: [{ key: item.price_key, price: 7, updated_at: at }],
      history: [{ key: item.price_key, price: 7, at }],
    }),
  );
  const before = getItem(2)!;
  assert.equal(before.price, 7);
  assert.ok(before.provenance!.history!.length >= 2);
  const cleared = JSON.parse(
    execFileSync(
      path.resolve(".venv/bin/python"),
      ["-m", "grocery_pipeline.enrichment.activity"],
      {
        env: process.env,
        input: JSON.stringify({ id: 2, key: item.category_key }),
        encoding: "utf8",
      },
    ),
  );
  assert.equal(cleared.cleared, true);
  const after = getItem(2)!;
  assert.equal(after.price, 7);
  assert.deepEqual(after.provenance?.history, []);
  assert.deepEqual(after.provenance?.proposal, before.provenance?.proposal);
  assert.equal(after.provenance?.automatic?.status, "extracted");
  const seed = JSON.parse(
    fs.readFileSync(process.env.FLYER_PRICE_OVERRIDES!, "utf8"),
  );
  seed.history.push({
    key: item.price_key,
    price: 8,
    at: "2100-01-01T00:00:00Z",
  });
  fs.writeFileSync(process.env.FLYER_PRICE_OVERRIDES!, JSON.stringify(seed));
  assert.equal(getItem(2)!.provenance!.history!.length, 1);
});

test("legacy capture failures expose a safe reason and correct the final failed stage without rewriting history", () => {
  const item = getItem(3)!;
  const hash = (
    getDb().prepare("SELECT content_hash FROM items WHERE id=3").get() as {
      content_hash: string;
    }
  ).content_hash;
  const file = path.join(
    dir,
    "state",
    "enrichment",
    "item-history",
    createHash("sha256").update(item.category_key!).digest("hex") + ".json",
  );
  const at = "2026-11-18T00:53:46Z";
  const audit = {
    identity: item.category_key,
    source_hash: hash,
    source_price: item.source_price,
    stage: "validation",
    outcome: "failed",
    updated_at: at,
    events: [
      {
        at,
        stage: "validation",
        outcome: "failed",
        message:
          "Offer extraction failed; continuing with the remaining offers.",
      },
    ],
    result: {
      status: "failed",
      code: "obscured_or_clipped",
      reason: "/private/raw-source-error",
    },
  };
  fs.writeFileSync(file, JSON.stringify(audit));
  const original = fs.readFileSync(file);
  const loaded = getItem(3)!;
  assert.match(
    loaded.provenance!.automatic!.reason!,
    /covered by another page element/,
  );
  assert.match(
    loaded.provenance!.automatic!.reason!,
    /OCR and AI extraction did not run/,
  );
  assert.equal(loaded.provenance!.history![0].stage, "capture");
  assert.doesNotMatch(JSON.stringify(loaded), /private\/raw-source-error/);
  assert.deepEqual(fs.readFileSync(file), original);
  for (const [code, message] of [
    ["analysis_ineligible", /active flyer and offer/],
    ["non_product_offer", /did not identify a product offer/],
  ] as const) {
    fs.writeFileSync(
      file,
      JSON.stringify({ ...audit, result: { ...audit.result, code } }),
    );
    assert.match(getItem(3)!.provenance!.automatic!.reason!, message);
  }
  for (const code of ["__proto__", "toString", "unknown"]) {
    fs.writeFileSync(
      file,
      JSON.stringify({ ...audit, result: { ...audit.result, code } }),
    );
    assert.equal(getItem(3)!.provenance!.automatic!.reason, undefined);
  }
});

test("only source-current completed product identities are eligible for Custom fallback", () => {
  const item = getItem(4)!;
  const hash = (
    getDb().prepare("SELECT content_hash FROM items WHERE id=4").get() as {
      content_hash: string;
    }
  ).content_hash;
  const file = path.join(
    dir,
    "state",
    "enrichment",
    "item-history",
    createHash("sha256").update(item.category_key!).digest("hex") + ".json",
  );
  const result = {
    status: "checks_passed",
    fields: { product: item.name, category: "produce" },
    issues: [] as string[],
  };
  const audit = {
    identity: item.category_key,
    source_hash: hash,
    source_price: item.source_price,
    stage: "validation",
    outcome: "succeeded",
    updated_at: "2026-11-18T00:00:00Z",
    events: [],
    result,
  };
  const eligible = (value: unknown) => {
    fs.writeFileSync(file, JSON.stringify(value));
    return getItem(4)!.provenance?.automatic?.reference_eligible === true;
  };
  assert.equal(eligible(audit), true);
  assert.equal(
    eligible({
      ...audit,
      result: {
        ...result,
        status: "needs_review",
        issues: [
          "No explicit physical quantity; numeric benchmarking is unavailable.",
        ],
      },
    }),
    true,
  );
  assert.equal(
    eligible({
      ...audit,
      result: {
        ...result,
        status: "needs_review",
        issues: ["product is not copied from OCR evidence."],
      },
    }),
    true,
  );
  assert.equal(
    eligible({
      ...audit,
      result: {
        ...result,
        fields: { ...result.fields, product: "metro" },
      },
    }),
    true,
  );
  assert.equal(
    eligible({
      ...audit,
      result: { ...result, fields: { ...result.fields, category: "meat" } },
    }),
    false,
  );
  assert.equal(
    eligible({
      ...audit,
      result: {
        ...result,
        status: "needs_review",
        issues: ["Model category conflicts with the high-confidence rule."],
      },
    }),
    false,
  );
  assert.equal(eligible({ ...audit, stage: "capture" }), false);
  assert.equal(eligible({ ...audit, source_price: 999 }), false);
  assert.equal(eligible({ ...audit, source_hash: "stale" }), false);
  assert.equal(eligible({ ...audit, outcome: "failed" }), false);
  assert.equal(
    eligible({ ...audit, result: { ...result, status: "invalid_output" } }),
    false,
  );
});
