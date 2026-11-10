import { test } from "node:test";
import assert from "node:assert/strict";
import { validPrice } from "../lib/price-overrides";

test("manual prices accept cents and the supported upper boundary", () => {
  for (const price of [0.01, 1, 4.98, 99999.99, 100000, 0.1 + 0.2]) {
    assert.equal(validPrice(price), true, String(price));
  }
});

test("manual prices reject invalid values without coercion or rounding", () => {
  for (const price of [
    null,
    undefined,
    "4.98",
    "",
    true,
    {},
    NaN,
    Infinity,
    -Infinity,
    0,
    -1,
    0.001,
    4.985,
    100000.01,
  ]) {
    assert.equal(validPrice(price), false, String(price));
  }
});
