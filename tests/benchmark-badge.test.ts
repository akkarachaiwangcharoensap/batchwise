import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import BenchmarkBadge from "../components/BenchmarkBadge";
import type { Benchmark } from "../lib/types";

const reference: Benchmark = {
  product_id: "apples",
  product_name: "Apples",
  source: "statscan",
  method: "exact_alias",
  match_kind: "exact",
  score: 1,
  confidence: "high",
  tokens: [],
  explanation: "Fixture match",
  unit: "per_100g",
  unit_quantity: 10,
  flyer_price: 0.2,
  benchmark_price: 0.4,
  source_price: 4,
  source_unit: "kg",
  basis: "1 kg",
  geography: "Ontario",
  geography_id: "ON",
  requested_scope: "ON",
  fallback: false,
  reference_month: "2026-10",
  difference: -0.2,
  percent_difference: -50,
  status: "below_benchmark",
  reason: "",
  conditional: false,
  stale: false,
  quality_flags: [],
  generation: "fixture",
};
const render = (patch: Partial<Benchmark> = {}) =>
  renderToStaticMarkup(
    createElement(BenchmarkBadge, { benchmark: { ...reference, ...patch } }),
  );

test("visible price bars keep actual amounts, proportions and a complete disclosure", () => {
  const markup = render();
  assert.match(markup, /<details[^>]*benchmark-badge/);
  assert.doesNotMatch(markup, /<details[^>]* open/);
  assert.match(markup, /50% below/);
  const summary = markup.split("</summary>")[0];
  const flyer = summary
    .split('data-price="flyer"')[1]
    .split('data-price="reference"')[0];
  assert.match(flyer, /width:50%/);
  assert.match(flyer, /\$2.00/);
  assert.match(summary.split('data-price="reference"')[1], /width:100%/);
  assert.match(summary, /\$4.00/);
  assert.match(markup, /per kg/);
  assert.match(markup, /Ontario/);
  assert.match(markup, /2026-10/);
  assert.match(markup, /high confidence/);
  assert.match(markup, /Statistics Canada/);
  assert.match(markup, /include sales and promotions/);
});

test("small, equal and above differences retain direction without false rounding to zero", () => {
  assert.match(render({ percent_difference: -0.01 }), /&lt;0.1% below/);
  assert.match(
    render({ percent_difference: 0.4, status: "near_benchmark" }),
    /0.4% above/,
  );
  assert.match(
    render({ percent_difference: 0, status: "near_benchmark" }),
    /0% same/,
  );
  assert.match(
    render({ percent_difference: 20, status: "above_benchmark" }),
    /20% above/,
  );
});

test("assumptions, approximate matches and other cautions remain visible in the summary", () => {
  const b = {
    ...reference,
    price_assumption: "Assuming $2.00 per lb",
    reference_note: "Original reference note",
    confidence: "low" as const,
    match_kind: "approximate" as const,
    conditional: true,
    stale: true,
    fallback: true,
  };
  const before = structuredClone(b);
  const markup = renderToStaticMarkup(
    createElement(BenchmarkBadge, { benchmark: b }),
  );
  const summary = markup.split("</summary>")[0];
  assert.match(
    summary,
    /aria-label="[^"]*Assumed price, Approx. match, Older data, Check terms, Region fallback/,
  );
  for (const label of [
    "Assumed price",
    "Approx. match",
    "Older data",
    "Check terms",
    "Region fallback",
  ])
    assert.ok(summary.includes(label));
  assert.match(markup, /Assuming \$2.00 per lb/);
  assert.match(markup, /Original reference note/);
  assert.deepEqual(b, before);
});

test("unresolved custom quantity has no numeric claim or price bars", () => {
  const markup = render({
    source: "custom",
    method: "analysis_custom_fallback",
    reference_month: null,
    percent_difference: null,
    flyer_price: null,
    match_kind: "approximate",
    confidence: "low",
  });
  assert.match(markup, /Check details/);
  assert.match(markup, /Custom estimate/);
  assert.match(markup, /Confirm the flyer price and quantity/);
  assert.doesNotMatch(markup, /\d%|data-price=/);
  assert.doesNotMatch(markup, /Adapted from/);
});

test("missing or non-finite comparisons do not invent a badge or zero-price bar", () => {
  assert.equal(
    renderToStaticMarkup(createElement(BenchmarkBadge, { benchmark: null })),
    "",
  );
  assert.equal(render({ percent_difference: null }), "");
  assert.equal(render({ percent_difference: NaN }), "");
  assert.equal(render({ percent_difference: Infinity }), "");
  assert.equal(render({ reference_month: null }), "");
  const missing = render({ flyer_price: null }).split("</summary>")[0];
  const flyer = missing
    .split('data-price="flyer"')[1]
    .split('data-price="reference"')[0];
  assert.match(flyer, /Unavailable/);
  assert.doesNotMatch(flyer, /benchmark-badge__track/);
  assert.match(missing.split('data-price="reference"')[1], /width:100%/);
  assert.match(render({ confidence: "none" }), /Confidence unavailable/);
  assert.match(
    render({ flyer_price: 0, percent_difference: -100 }),
    /data-price="flyer"[\s\S]*?width:0%/,
  );
});

test("displayed amounts share the published package or count basis", () => {
  const summary = render({
    unit: "per_each",
    unit_quantity: 12,
    source_unit: "dozen",
    flyer_price: 2,
    benchmark_price: 3,
    source_price: 36,
  }).split("</summary>")[0];
  assert.match(summary, /per dozen/);
  assert.match(summary, /\$24.00/);
  assert.match(summary, /\$36.00/);
});
