import { restoreReferenceSuggestions } from "../lib/benchmark-display";
import { validateUserValue } from "../lib/user-data/validation";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzedCustomReference,
  analyzedCustomComparison,
  analyzedCustomMatch,
} from "../lib/analyzed-reference";
import { browseComparison } from "../lib/browse-comparison";
import type { FlyerItem, Benchmark, ItemProvenance } from "../lib/types";
import type { CustomReference } from "../lib/custom-references";
import type { PersonalChoice } from "../lib/benchmark-display";

const reference: CustomReference = {
  id: "custom:kiwi",
  name: "Kiwis",
  price: 8,
  quantity: 1,
  unit: "kg",
  date: "2026-11-01",
  area: "Ontario",
  notes: "My estimate",
};
const provenance: ItemProvenance = {
  manual_fields: [],
  automatic: {
    status: "extracted",
    stage: "validation",
    updated_at: "2026-11-18",
    issues_count: 0,
    reference_eligible: true,
  },
};
const item = {
  item_id: 1,
  name: "Kiwi 1 kg",
  category: "produce",
  price: 4,
  calc_unit: "per_100g",
  calc_unit_price: 0.4,
  calc_basis: "1 kg",
  provenance,
  benchmark: null,
} as FlyerItem;
const choice = {
  source: "none",
  productId: "",
  kind: "approximate",
  quantity: "",
  quantityUnit: "kg",
  pricingMode: "stored",
  generation: "",
  benchmark: null,
} as PersonalChoice;

test("analyzed items use a unique Custom match only after StatCan, and personal choices/removals win", () => {
  assert.equal(analyzedCustomReference(item, [reference])?.id, reference.id);
  const fallback = browseComparison(item, null, "", "ON", [reference])!;
  assert.equal(fallback.source, "custom");
  assert.equal(fallback.method, "analysis_custom_fallback");
  assert.equal(fallback.confidence, "low");
  assert.equal(fallback.percent_difference, -50);
  assert.match(fallback.explanation, /Automatically selected/);
  const statscan = {
    product_id: "123",
    source: "statscan",
    percent_difference: -20,
    benchmark_price: 0.5,
  } as Benchmark;
  assert.equal(
    analyzedCustomReference({ ...item, benchmark: statscan }, [reference]),
    null,
  );
  assert.equal(
    browseComparison({ ...item, benchmark: statscan }, null, "", "ON", [
      reference,
    ]),
    statscan,
  );
  assert.equal(browseComparison(item, choice, "", "ON", [reference]), null);
  const chosen = {
    ...choice,
    source: "custom",
    productId: "custom:manual",
  } as PersonalChoice;
  assert.equal(browseComparison(item, chosen, "", "ON", [reference]), null);
  assert.equal(
    browseComparison(
      item,
      { ...choice, source: "custom", productId: reference.id },
      "",
      "ON",
      [reference],
    )?.method,
    "personal_override",
  );
});

test("unrelated, ambiguous, conflicting, generic, unanalyzed and failed items leave no Custom match", () => {
  for (const name of [
    "Kiwi or apples 1 kg",
    "Kiwi & apples",
    "Produce",
    "Fruit",
    "Apples 1 kg",
  ])
    assert.equal(
      analyzedCustomReference({ ...item, name }, [reference]),
      null,
      name,
    );
  for (const status of [
    "failed",
    "cancelled",
    "running",
    "pending",
    "skipped",
  ] as const)
    assert.equal(
      analyzedCustomReference(
        {
          ...item,
          provenance: {
            ...provenance,
            automatic: { ...provenance.automatic!, status },
          },
        },
        [reference],
      ),
      null,
      status,
    );
  assert.equal(
    analyzedCustomReference({ ...item, provenance: undefined }, [reference]),
    null,
  );
  assert.equal(
    analyzedCustomReference(
      {
        ...item,
        provenance: {
          ...provenance,
          automatic: { ...provenance.automatic!, reference_eligible: false },
        },
      },
      [reference],
    ),
    null,
  );
  assert.equal(
    analyzedCustomReference({ ...item, category: "bakery" }, [reference]),
    null,
  );
  assert.equal(
    analyzedCustomReference(item, [
      reference,
      { ...reference, id: "custom:duplicate" },
    ]),
    null,
  );
  assert.equal(
    analyzedCustomReference(item, [{ ...reference, unit: "each" }]),
    null,
  );
  assert.equal(analyzedCustomReference(item, []), null);
  assert.equal(
    analyzedCustomReference({ ...item, storage: "frozen" }, [reference]),
    null,
  );
});

test("Custom defaults follow the current profile library, edits and removals without inventing quantities", () => {
  assert.equal(
    analyzedCustomComparison(item, [{ ...reference, price: 4 }])
      ?.percent_difference,
    0,
  );
  assert.equal(analyzedCustomComparison(item, []), null);
  assert.equal(
    analyzedCustomComparison(item, [{ ...reference, name: "Apples" }]),
    null,
  );
  const noQuantity = {
    ...item,
    calc_unit: null,
    calc_unit_price: null,
    calc_basis: null,
  };
  const comparison = analyzedCustomComparison(noQuantity, [reference])!;
  assert.equal(comparison.product_id, reference.id);
  assert.equal(comparison.percent_difference, null);
  assert.equal(comparison.flyer_price, null);
  assert.equal(comparison.status, "not_comparable");
  assert.equal(
    analyzedCustomReference(
      {
        ...item,
        provenance: {
          ...provenance,
          automatic: { ...provenance.automatic!, status: "needs_review" },
        },
      },
      [reference],
    )?.id,
    reference.id,
  );
});

test("bilingual organic garlic uses a general Custom reference with an honest note and no guessed quantity", () => {
  const garlic = { ...reference, id: "custom:garlic", name: "Garlic" };
  const source = {
    ...item,
    name: "AIL BIOLOGIQUE | ORGANIC GARLIC",
    price: 4.99,
    calc_unit: null,
    calc_unit_price: null,
    calc_basis: null,
  };
  const match = analyzedCustomMatch(source, [garlic])!;
  assert.equal(match.reference.id, garlic.id);
  assert.equal(match.general, true);
  assert.match(match.note, /Organic flyer item compared with a general Garlic/);
  const comparison = analyzedCustomComparison(source, [garlic])!;
  assert.equal(comparison.product_name, "Garlic");
  assert.equal(comparison.percent_difference, null);
  assert.equal(comparison.flyer_price, null);
  assert.equal(comparison.match_kind, "approximate");
  assert.equal(comparison.reference_note, match.note);
  const organic = { ...garlic, id: "custom:organic", name: "Organic Garlic" };
  assert.equal(
    analyzedCustomReference(source, [garlic, organic])?.id,
    organic.id,
  );
  assert.equal(
    analyzedCustomReference(source, [
      garlic,
      { ...garlic, id: "custom:duplicate" },
    ]),
    null,
  );
  assert.equal(
    analyzedCustomReference(source, [
      organic,
      { ...organic, id: "custom:duplicate" },
      garlic,
    ]),
    null,
  );
  assert.equal(
    analyzedCustomReference({ ...source, name: "Garlic" }, [organic]),
    null,
  );
  for (const name of [
    "AIL BIOLOGIQUE | ORGANIC GINGER",
    "Garlic | Onion",
    "Roasted Garlic",
    "Dried Garlic",
    "Garlic or ginger",
    "Garlic & ginger",
    "Organic produce",
  ])
    assert.equal(
      analyzedCustomReference({ ...source, name }, [garlic]),
      null,
      name,
    );
  assert.equal(
    analyzedCustomReference({ ...source, calc_unit: "per_each" }, [garlic]),
    null,
  );
  assert.equal(
    analyzedCustomReference({ ...source, name: "Ail" }, [garlic])?.id,
    garlic.id,
  );
  assert.equal(
    analyzedCustomReference({ ...source, name: "PC Organics Garlic" }, [garlic])
      ?.id,
    garlic.id,
  );
});

test("retained bilingual produce titles resolve to the same variety in a Custom library", () => {
  for (const [name, expected] of [
    ["AUBERGINE | EGGPLANT", "Eggplant"],
    ["AVOCATS BIOLOGIQUES | ORGANIC AVOCADOES", "Organic Avocado"],
    ["BLEUETS | BLUEBERRIES, 340 G", "Blueberries"],
    ["ORGANIC CARROTS | CAROTTES BIOLOGIQUES", "Organic Carrot"],
    ["CÉLERI | CELERY", "Celery"],
    ["RASPBERRIES | FRAMBOISES", "Raspberries"],
    ["canneberges | cranberries", "Cranberries"],
    ["CANTALOUPS | CANTALOUPES", "Cantaloupe"],
    ["chou nappa | nappa cabbage", "Napa cabbage"],
    ["COURGES | SQUASHES", "Squash"],
    ["MINI CUCUMBERS | MINI CONCOMBRES", "Mini cucumbers"],
    ["champignons blancs | white mushrooms", "White mushrooms"],
    ["OIGNONS JAUNES | YELLOW ONIONS", "Yellow onion"],
    ["OIGNONS VERTS | GREEN ONIONS", "Green onions"],
    ["MANGUE PALMER | PALMER MANGO", "Palmer mango"],
    ["PAMPLEMOUSSE ROUGE | RED GRAPEFRUIT", "Red grapefruit"],
    ["POIRES ROCHA | ROCHA PEARS", "Rocha pears"],
    ["POMMES HONEYCRISP | HONEYCRISP APPLES", "Honeycrisp apples"],
    ["TOMATES ROMA | ROMA TOMATOES", "Roma tomatoes"],
    ["ANANAS | PINEAPPLE", "Pineapple"],
    ["PARSNIPS | PANAIS", "Parsnips"],
    ["CHOU-FLEUR | CAULIFLOWER", "Cauliflower"],
    ["CHOUX DE BRUXELLES | BRUSSELS SPROUTS", "Brussels sprouts"],
    ["POMMES DE TERRE | POTATOES", "Potatoes"],
    ["pommes de terre Russet | Russet Potatoes", "Russet potatoes"],
    ["SWEET POTATOES | PATATES DOUCES", "Sweet potatoes"],
  ]) {
    const match = analyzedCustomMatch({ ...item, name }, [
      reference,
      { ...reference, id: "custom:expected", name: expected },
    ]);
    assert.equal(match?.reference.name, expected, name);
    assert.equal(match?.general, false, name);
  }
});

test("produce aliases preserve different varieties, preparations and alternatives", () => {
  assert.equal(
    analyzedCustomMatch(
      { ...item, name: "ANANAS | PINEAPPLE, 398 ML", calc_unit: "per_100ml" },
      [{ ...reference, name: "Pineapple" }],
    ),
    null,
  );
  for (const [name, target] of [
    ["MINI CUCUMBERS | MINI CONCOMBRES", "Cucumber"],
    ["chou nappa | nappa cabbage", "Green cabbage"],
    ["POIRES ROCHA | ROCHA PEARS", "Bartlett pears"],
    ["OIGNONS VERTS | GREEN ONIONS", "Yellow onion"],
    ["CÉLERI | CELERY STALKS", "Celery"],
    [
      "BLEUETS OU FRAMBOISES | BLUEBERRIES OR RASPBERRIES, 170 G",
      "Raspberries",
    ],
    ["sauce tomate Selection | Selection tomato", "Tomatoes"],
    ["POMMES DE TERRE | POTATOES", "Apples"],
    ["SWEET POTATOES | PATATES DOUCES", "Potatoes"],
    ["pommes de terre Russet | Russet Potatoes", "Potatoes"],
    ["tomates cerises | tomatoes", "Tomatoes"],
    ["MANGUE ROUGE OU ATAULFO | MANGOES", "Mango"],
  ]) {
    assert.equal(
      analyzedCustomMatch({ ...item, name }, [{ ...reference, name: target }]),
      null,
      name,
    );
  }
});

test("explicit reanalysis restores automatic references without losing quantity or overriding selected products", () => {
  const removed = {
    ...choice,
    quantity: "2",
    quantityUnit: "kg",
    pricingMode: "package" as const,
  };
  const restored = restoreReferenceSuggestions(removed)!;
  assert.equal(restored.referenceMode, "automatic");
  assert.equal(restored.quantity, "2");
  assert.equal(restored.pricingMode, "package");
  assert.equal(removed.referenceMode, undefined);
  validateUserValue("flyer:benchmark-choice:v1:test", JSON.stringify(restored));
  assert.ok(
    Math.abs(
      browseComparison(item, restored, "", "ON", [reference])!
        .percent_difference! + 75,
    ) < 1e-10,
  );
  assert.equal(browseComparison(item, removed, "", "ON", [reference]), null);
  const newerRemoval = {
    ...restored,
    referenceMode: "manual" as const,
    source: "none" as const,
    productId: "",
  };
  assert.equal(
    browseComparison(item, newerRemoval, "", "ON", [reference]),
    null,
  );
  const selected = {
    ...choice,
    source: "custom" as const,
    productId: reference.id,
  };
  assert.equal(restoreReferenceSuggestions(selected), selected);
  assert.equal(restoreReferenceSuggestions(null), null);
  assert.throws(() =>
    validateUserValue(
      "flyer:benchmark-choice:v1:test",
      JSON.stringify({ ...restored, referenceMode: "invalid" }),
    ),
  );
});
