import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shoppingChecklist,
  checklistText,
  checklistMailto,
  shoppingProductDetails,
} from "../lib/shopping-checklist";
import type { PlannerState } from "../lib/planner";
import type { Benchmark, FlyerItem } from "../lib/types";
const state = {
  activeList: "a",
  lists: [
    {
      id: "a",
      name: "Weekly & fresh",
      entries: [
        {
          name: "Berries & chèvre",
          amount: 2,
          unit: "kg",
          checked: false,
          deal: { merchant: "Farm <Fresh>", price: 5, item_id: 99 },
        },
        { name: "Eggs", amount: 1, unit: "dozen", checked: true, deal: null },
      ],
    },
    {
      id: "b",
      name: "Pantry",
      entries: [
        { name: "Rice", amount: 1, unit: "offer", checked: false, deal: null },
      ],
    },
  ],
} as PlannerState;
test("shopping checklist honors group and completion choices without leaking prices or profile links", () => {
  const groups = shoppingChecklist(state, false, false);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].rows.length, 1);
  assert.equal(groups[0].rows[0].quantity, "2 kg");
  assert.equal(
    shoppingChecklist(state, true, true).reduce((n, g) => n + g.rows.length, 0),
    3,
  );
  const text = checklistText(groups);
  assert.ok(text.includes("Berries & chèvre"));
  assert.ok(text.includes("Farm <Fresh>"));
  assert.ok(!text.includes("$5"));
  assert.ok(!text.includes("/item/"));
  const url = checklistMailto(groups);
  assert.ok(url.startsWith("mailto:?subject="));
  assert.equal(new URL(url).searchParams.get("body"), text);
  assert.equal(state.lists[0].entries[1].checked, true);
});
test("email export never truncates a large shopping list or accepts line breaks in names as headers", () => {
  const groups = [
    {
      name: "Large",
      rows: Array.from({ length: 100 }, (_, index) => ({
        name: `Grocery ${index + 1} ${"long name ".repeat(15)}`,
        quantity: "1 kg",
        store: "",
        checked: false,
      })),
    },
  ];
  const url = checklistMailto(groups);
  assert.ok(url.length > 1800);
  assert.equal(new URL(url).searchParams.get("body"), checklistText(groups));
  assert.ok(checklistText([{ name: "A\nB", rows: [] }]).includes("A B"));
});

test("concise exports keep price, expiry and attributed comparisons without long product details", () => {
  const item = {
    name: "Apples 1 kg",
    price: 2,
    price_display: "$2.00",
    calc_basis: "1 kg package",
    brand: "Test",
    description: "Fresh apples",
    valid_to: "2026-11-20T23:59:59-05:00",
    sale_story: "A long promotional story",
  } as FlyerItem;
  const b: Benchmark = {
    product_id: "21",
    product_name: "Apples",
    source: "statscan",
    unit: "per_100g",
    benchmark_price: 0.4,
    flyer_price: 0.2,
    geography: "Ontario",
    reference_month: "2026-09",
    confidence: "high",
    method: "token_match",
    score: 0.9,
    quality_flags: [],
    conditional: false,
    stale: false,
    tokens: [],
    explanation: "Test match",
    source_price: 4,
    source_unit: "kg",
    basis: "1 kg package",
    geography_id: "6",
    requested_scope: "ON",
    fallback: false,
    difference: -0.2,
    percent_difference: -50,
    status: "below_benchmark",
    reason: "",
    generation: "test-generation",
  };
  const below = shoppingProductDetails(item, b, "").join("\n");
  assert.match(below, /Statistics Canada/);
  assert.match(below, /50.0% below/);
  assert.match(below, /\$2.00 per kg less/);
  assert.match(below, /Ontario/);
  assert.match(below, /2026-09/);
  assert.match(below, /high confidence/);
  assert.match(below, /Flyer price: \$2.00 · 1 kg package/);
  assert.match(below, /Expires: Nov 20, 2026/);
  assert.doesNotMatch(
    below,
    /Test|Fresh apples|promotional story|Retained flyer|Product details|Reference area/,
  );
  assert.equal(below.split("\n").length, 4);
  const above = shoppingProductDetails(
    item,
    { ...b, source: "custom", flyer_price: 0.6 },
    "Saved listing",
  ).join("\n");
  assert.match(above, /50.0% above/);
  assert.match(above, /Custom estimate/);
  assert.match(
    shoppingProductDetails(item, { ...b, flyer_price: 0.4 }, "").join(" "),
    /0.0% equal to/,
  );
  assert.match(
    shoppingProductDetails(
      item,
      { ...b, flyer_price: null, reason: "Incompatible quantity" },
      "",
    ).join(" "),
    /Comparison unavailable: Incompatible quantity/,
  );
  assert.ok(
    !shoppingProductDetails(item, { ...b, unit: null }, "").some(
      (line) => line.includes("each") || line.startsWith("Comparison:"),
    ),
  );
  assert.match(
    shoppingProductDetails(item, null, "Unverified", "Removed by you").join(
      " ",
    ),
    /Reference: Removed by you/,
  );
  assert.match(
    shoppingProductDetails(
      item,
      { ...b, stale: true, conditional: true, quality_flags: ["E"] },
      "Expired",
    ).join(" "),
    /Older reference data/,
  );
  const row = {
    name: "Apple",
    quantity: "1 kg",
    store: "Store",
    checked: false,
    details: shoppingProductDetails(item, b, ""),
  };
  assert.match(checklistText([{ name: "Shop", rows: [row] }]), /50.0% below/);
});
