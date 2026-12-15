import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shoppingChecklist,
  checklistText,
  checklistMailto,
  shoppingProductDetails,
  shoppingEmail,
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
  assert.equal(
    new URL(url).searchParams.get("body"),
    shoppingEmail(groups).text,
  );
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
  assert.equal(
    new URL(url).searchParams.get("body"),
    shoppingEmail(groups).text,
  );
  assert.ok(checklistText([{ name: "A\nB", rows: [] }]).includes("A B"));
});

test("email groups by store across lists without combining quantities or dropping checkmarks", () => {
  const row = {
    name: "Apples",
    quantity: "1 offer(s)",
    store: "Store B",
    checked: false,
    emailPrice: "$2.00",
    details: [
      "Flyer price: $2.00 · 1 kg",
      "Expires: Dec 16, 2026",
      "Reference: No reference selected",
    ],
  };
  const groups = [
    {
      name: "Weekly",
      rows: [
        row,
        { ...row, name: "Milk", store: "Store A" },
        { ...row, name: "Bread", store: "" },
      ],
    },
    {
      name: "Pantry",
      rows: [{ ...row, store: " store  b ", quantity: "2 kg", checked: true }],
    },
  ];
  const email = shoppingEmail(groups);
  assert.equal(email.text.match(/🏪 Store B/g)?.length, 1);
  assert.ok(
    email.text.indexOf("🏪 Store A") < email.text.indexOf("🏪 Store B"),
  );
  assert.ok(
    email.text.indexOf("📝 Choose a store") > email.text.indexOf("🏪 Store B"),
  );
  assert.match(email.text, /☐ Apples\r\nQty: 1 offer · Weekly/);
  assert.match(email.text, /☑ Apples\r\nQty: 2 kg · Pantry/);
  assert.match(email.text, /💵 \$2.00\r\n📅 Ends Dec 16, 2026\r\n\r\n/);
  assert.match(checklistMailto(groups), /%0D%0A%0D%0A/);
  assert.doesNotMatch(email.text, /No reference selected/);
  assert.match(email.html, /<strong>🏪 Store B<\/strong>/);
  assert.match(email.html, /<strong>Apples<\/strong>/);
  assert.match(email.html, /💵 <strong>\$2.00<\/strong>/);
  assert.match(email.html, /font-size:22px/);
  assert.match(email.html, /font-size:18px/);
  assert.match(email.html, /<br>Qty:/);
  assert.equal(groups[1].rows[0].quantity, "2 kg");
});

test("simple email escapes untrusted text and removes reference and comparison details", () => {
  const email = shoppingEmail([
    {
      name: "Shop\nBcc: nobody",
      rows: [
        {
          name: '<img src=x onerror="alert(1)">',
          quantity: "2 kg",
          store: "Farm <Fresh>",
          checked: false,
          emailPrice: "$5.00 · members only",
          details: [
            "Flyer price: $5 (edited)",
            "Reference: Statistics Canada · $4.00 per kg · Ontario · 2026-09 · high confidence",
            "Comparison: 25.0% below reference · $1.00 per kg less · flyer $3.00 per kg",
            "Saved price · availability unverified",
            "Expired offer",
            "Assumed pricing unit · Conditional offer",
          ],
        },
      ],
    },
  ]);
  assert.doesNotMatch(email.html, /<img|onerror="|<Fresh>/);
  assert.match(email.html, /&lt;img/);
  assert.match(email.html, /Farm &lt;Fresh&gt;/);
  assert.doesNotMatch(email.text, /Shop\nBcc:/);
  for (const term of [
    "Ontario",
    "2026-09",
    "high confidence",
    "Statistics Canada",
    "availability unverified",
    "Assumed pricing unit",
    "Conditional offer",
  ]) {
    assert.ok(!email.text.includes(term));
    assert.ok(!email.html.includes(term));
  }
  assert.match(email.text, /💵 \$5.00 · members only/);
  assert.match(email.text, /⚠️ Expired offer/);
  assert.doesNotMatch(
    email.text,
    /reference|comparison|calculated|confidence|📊/i,
  );
  assert.doesNotMatch(
    email.html,
    /reference|comparison|calculated|confidence|📊/i,
  );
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
