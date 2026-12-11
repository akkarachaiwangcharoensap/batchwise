import { test } from "node:test";
import assert from "node:assert/strict";
import { productBenchmark } from "../lib/product-details";

test("the real mushroom origin/SKU correction retains its matched reference without approving other text edits", () => {
  const payload = JSON.stringify({
    product_id: "38",
    product_name: "Mushrooms",
    confidence: "low",
    unit: "per_100g",
    flyer_price: 0.6344,
    benchmark_price: 1.1189,
    status: "below_benchmark",
  });
  const note = {
    description: "Product of Canada\n#1286692/206603",
    verified_description: true,
  };
  assert.equal(
    productBenchmark(payload, JSON.stringify(note), 0.6344, "per_100g"),
    payload,
  );
  assert.equal(
    productBenchmark(
      payload,
      JSON.stringify({ ...note, verified_description: false }),
      0.6344,
      "per_100g",
    ),
    null,
  );
  assert.equal(
    productBenchmark(
      payload,
      JSON.stringify({ ...note, description: "Organic white mushrooms" }),
      0.6344,
      "per_100g",
    ),
    null,
  );
  assert.equal(
    productBenchmark(
      payload,
      JSON.stringify({ ...note, name: "Mushroom sauce" }),
      0.6344,
      "per_100g",
    ),
    null,
  );
  assert.equal(
    JSON.parse(
      productBenchmark(payload, JSON.stringify(note), 0.9, "per_100g")!,
    ).status,
    "not_comparable",
  );
});

test("a corrected conditional offer retains its calculation and condition label", () => {
  const payload = JSON.stringify({
    product_id: "21",
    confidence: "high",
    unit: "per_100g",
    flyer_price: 0.5,
    benchmark_price: 1,
    conditional: true,
    stale: false,
  });
  const result = JSON.parse(
    productBenchmark(payload, JSON.stringify({ price: 3 }), 0.3, "per_100g")!,
  );
  assert.equal(result.status, "below_benchmark");
  assert.equal(result.conditional, true);
  assert.equal(result.flyer_price, 0.3);
  assert.equal(result.percent_difference, -70);
});
