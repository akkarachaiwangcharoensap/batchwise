import test from "node:test";
import assert from "node:assert/strict";
import {
  clarificationGuidance,
  clarificationNextStep,
} from "../lib/clarification-guidance";

test("partial product descriptions receive optional comparison guidance", () => {
  assert.equal(clarificationGuidance(""), "");
  const nameOnly = clarificationGuidance("Boneless chicken thighs");
  assert.match(nameOnly, /a price/);
  assert.match(nameOnly, /package size or pricing unit/);
  assert.match(nameOnly, /still update the product alone/);
  assert.doesNotMatch(
    clarificationGuidance("Apples 500 g"),
    /include a package/,
  );
  assert.match(clarificationGuidance("Oranges $0.84"), /include a package/);
});

test("complete comparison descriptions need no missing-information hint", () => {
  for (const text of [
    "These are navel oranges at $0.84 per pound.",
    "Apples, one 500 gram bag for 2.99 dollars.",
    "Milk 2 L for $4.99",
    "Oranges 84¢/lb",
    "Name: Apples\nPrice: $2.99\nPackage size: 500 g",
    "Price: $2.99\nPricing unit: pound",
    "Pork shoulder sold by the pound costs 2.30 dollars.",
  ])
    assert.equal(clarificationGuidance(text), "", text);
});

test("remaining review notes become actionable plain-language feedback", () => {
  assert.match(
    clarificationNextStep(["Package size or pricing unit needs confirmation."]),
    /Add one package size or pricing unit/,
  );
  assert.doesNotMatch(
    clarificationNextStep(["Package size or pricing unit needs confirmation."]),
    /Include one price/,
  );
  assert.match(
    clarificationNextStep(["No explicit offer price extracted."]),
    /Include one price/,
  );
  assert.match(
    clarificationNextStep(["Product identity needs review."]),
    /Describe one product/,
  );
});
