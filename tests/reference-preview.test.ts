import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { getItem, runQuery, parseFilters } from "../lib/query";
import { lookupBenchmark } from "../lib/benchmark-lookup";
import { referenceComparison } from "../lib/reference-comparison";
import { referencePreviews } from "../lib/reference-preview";
import { browseComparison } from "../lib/browse-comparison";
import { cacheSet, cacheGet } from "../lib/cache";
import type { BenchmarkLookup } from "../lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reference-preview-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
Object.assign(process.env, {
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});
const source = new Database(process.env.FLYER_DB!);
source
  .prepare(
    "UPDATE items SET name='Apples',calc_unit=NULL,calc_unit_price=NULL,calc_basis=NULL,post_price_text=NULL,description=NULL,content_hash='assumed-reference-fixture',updated_at='2099-01-01 00:00:00' WHERE id=2",
  )
  .run();
source.close();
execFileSync(
  path.resolve(".venv/bin/python"),
  ["-m", "grocery_pipeline", "match"],
  { env: process.env },
);
const derived = new Database(process.env.BENCHMARK_DB!);
derived
  .prepare(
    "UPDATE comparisons SET payload=json_set(payload,'$.percent_difference',NULL,'$.benchmark_price',NULL,'$.flyer_price',NULL,'$.difference',NULL,'$.unit',NULL,'$.status','not_comparable'),status='not_comparable' WHERE flyer_item_id=2",
  )
  .run();
derived.close();
const filters = parseFilters(
  new URLSearchParams("province=ON&limit=200&groceries=0"),
);

test("Browse supplies the item view’s assumed-rate estimate without promoting it into stored benchmarks", () => {
  const item = getItem(2, "", "ON")!;
  const lookup = lookupBenchmark(item, item.benchmark!.product_id, "", "ON")!;
  const detail = referenceComparison(item, lookup);
  const body = runQuery(filters);
  const tile = body.items.find((row) => row.item_id === 2)!;
  assert.equal(tile.benchmark?.percent_difference, null);
  assert.equal(
    tile.comparison_preview?.percent_difference,
    detail?.percent_difference,
  );
  assert.equal(tile.comparison_preview?.method, "reference_preview");
  const above = runQuery(
    parseFilters(new URLSearchParams("province=ON&average=above&limit=200")),
  );
  assert.ok(above.items.some((row) => row.item_id === 2));
  const below = runQuery(
    parseFilters(new URLSearchParams("province=ON&average=below&limit=200")),
  );
  assert.ok(!below.items.some((row) => row.item_id === 2));
  assert.equal(tile.comparison_preview?.geography, "Ontario");
  assert.equal(
    tile.comparison_preview?.reference_month,
    lookup.observation?.ref_month,
  );
  assert.match(
    tile.comparison_preview!.price_assumption!,
    /Assuming \$2.00 per lb/,
  );
  assert.equal(tile.comparison_preview?.confidence, "low");
  assert.equal("comparison_preview" in item, false);
  cacheSet("preview", body);
  assert.equal(
    cacheGet("preview")!.items.find((row) => row.item_id === 2)!
      .comparison_preview,
    null,
  );
});

test("preview gates reject ambiguous/conditional offers, missing references and unavailable observations", () => {
  const item = getItem(2, "", "ON")!;
  for (const changes of [
    { name: "Apples or pears" },
    { description: "1-2 kg" },
    { pre_price_text: "2/$5" },
    { sale_story: "Member Price Limit 2" },
    { sale_story: "Prix membre · Limite 2" },
    { price_display: "2/$5" },
    { price: null },
    { benchmark: null },
  ]) {
    assert.equal(
      referencePreviews("", "ON")({ ...item, ...changes }).comparison_preview,
      undefined,
    );
  }
  const lookup = lookupBenchmark(item, item.benchmark!.product_id, "", "ON")!;
  assert.equal(
    referenceComparison(item, { ...lookup, observation: null })
      ?.percent_difference,
    null,
  );
  assert.equal(referenceComparison(item, { ...lookup, selected: null }), null);
  assert.equal(
    referencePreviews(
      "",
      "ON",
    )({ ...item, benchmark: { ...item.benchmark!, percent_difference: 5 } })
      .comparison_preview,
    undefined,
  );
});

test("confirmed quantities, incompatible units and per-package choices retain their calculations", () => {
  const item = getItem(2, "", "ON")!;
  const lookup = lookupBenchmark(item, item.benchmark!.product_id, "", "ON")!;
  const explicit = referenceComparison(item, lookup, {
    quantity: "2",
    quantityUnit: "kg",
    pricingMode: "package",
    kind: "exact",
  })!;
  assert.equal(explicit.flyer_price, 0.1);
  assert.equal(explicit.price_assumption, undefined);
  assert.equal(explicit.match_kind, "exact");
  assert.equal(
    referenceComparison(item, lookup, {
      quantity: "2",
      quantityUnit: "L",
      pricingMode: "package",
    })?.percent_difference,
    null,
  );
  const current = referenceComparison(
    { ...item, name: "ACORN SQUASH", price: 0.99 },
    {
      ...lookup,
      observation: {
        ...lookup.observation!,
        canonical_price: 0.33,
        value: 3.3,
      },
    } as BenchmarkLookup,
  )!;
  assert.ok(Math.abs(current.percent_difference! - -33.861321344536734) < 1e-9);
});

test("personal references and explicit removals override previews, with current generation and area checks", () => {
  const item = getItem(2, "", "ON")!;
  const preview = referencePreviews("", "ON")(item).comparison_preview!;
  const tile = { ...item, comparison_preview: preview };
  const generation = preview.generation;
  assert.equal(browseComparison(tile, null, generation, "ON"), preview);
  assert.equal(browseComparison(tile, null, "old", "ON"), item.benchmark);
  const choice = {
    productId: preview.product_id!,
    kind: "exact" as const,
    quantity: "1",
    quantityUnit: "lb",
    generation,
    benchmark: { ...preview, method: "personal_override" },
  };
  assert.equal(
    browseComparison({ ...tile, benchmark: null }, choice, generation, "ON"),
    choice.benchmark,
  );
  assert.equal(browseComparison(tile, choice, generation, "QC"), null);
  assert.equal(browseComparison(tile, choice, "old", "ON"), null);
  assert.equal(
    browseComparison(
      tile,
      { ...choice, productId: "", benchmark: null },
      generation,
      "ON",
    ),
    null,
  );
});

test("applied analysis becomes the active reference on detail and Browse and expires with the catalog generation", () => {
  const item = getItem(2, "", "ON")!;
  const generation = lookupBenchmark(
    item,
    item.benchmark!.product_id,
    "",
    "ON",
  )!.generation;
  const file = path.join(dir, "state", "product-details.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (version: string) =>
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        offers: {
          [item.category_key!]: {
            price_key: item.price_key,
            source_hash: "assumed-reference-fixture",
            revision: "revision-1",
            manual: {},
            ai: {
              description: "Product of Canada",
              quantity: {
                text: "1 kg",
                unit: "per_100g",
                mode: "package",
                divisor: 10,
              },
            },
            reference: {
              product_id: item.benchmark!.product_id,
              series: "Apples, per kilogram",
              generation: version,
              unit: "per_100g",
              category: item.category,
              offer_revision: "revision-1",
            },
          },
        },
      }),
    );
  try {
    write(generation);
    const detail = getItem(2, "", "ON")!;
    const tile = runQuery(filters).items.find((row) => row.item_id === 2)!;
    assert.equal(detail.description, "Product of Canada");
    assert.equal(detail.benchmark?.method, "verified_analysis");
    assert.equal(tile.benchmark?.product_id, detail.benchmark?.product_id);
    assert.equal(
      tile.benchmark?.percent_difference,
      detail.benchmark?.percent_difference,
    );
    assert.equal(detail.benchmark?.geography, "Ontario");
    write("retired-catalog-generation");
    const expired = getItem(2, "", "ON")!.benchmark;
    assert.notEqual(expired?.method, "verified_analysis");
    assert.equal(expired?.status, "not_comparable");
    assert.equal(expired?.benchmark_price, null);
  } finally {
    fs.rmSync(file, { force: true });
  }
});
