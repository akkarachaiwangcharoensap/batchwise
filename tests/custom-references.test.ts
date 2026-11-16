import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOM_REFERENCES_KEY,
  customPrice,
  parseCustomReferences,
  type CustomReference,
} from "../lib/custom-references";
import { validateUserValue } from "../lib/user-data/validation";
import { customComparison } from "../lib/custom-comparison";
import { type PersonalChoice } from "../lib/benchmark-display";
import type { FlyerItem } from "../lib/types";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  openUserDb,
  newProfile,
  profileHash,
  readUserData,
  writeUserData,
} from "../lib/user-data/server";
const reference: CustomReference = {
  id: "custom:test",
  name: "Blueberries",
  price: 4.98,
  quantity: 1,
  unit: "lb",
  date: "",
  area: "",
  notes: "My estimate",
};
const choice: PersonalChoice = {
  productId: reference.id,
  kind: "approximate",
  quantity: "",
  quantityUnit: "kg",
  pricingMode: "stored",
  generation: "old-statscan",
  benchmark: null,
};
const item = {
  name: "Blueberries 1 kg",
  price: 8,
  calc_unit: "per_100g",
  calc_unit_price: 0.8,
} as FlyerItem;
test("custom records validate at the API boundary and reject invalid dates, amounts, units and duplicate IDs", () => {
  validateUserValue(CUSTOM_REFERENCES_KEY, JSON.stringify([reference]));
  for (const patch of [
    { price: 0 },
    { price: null },
    { price: "4" },
    { quantity: -1 },
    { unit: "gallon" },
    { unit: "__proto__" },
    { date: "2026-02-30" },
    { name: " " },
    { notes: "x".repeat(1001) },
  ])
    assert.throws(() =>
      validateUserValue(
        CUSTOM_REFERENCES_KEY,
        JSON.stringify([{ ...reference, ...patch }]),
      ),
    );
  assert.throws(() =>
    parseCustomReferences(JSON.stringify([reference, reference])),
  );
  assert.throws(() =>
    parseCustomReferences(JSON.stringify(Array(101).fill(reference))),
  );
});
test("custom comparisons use exact weight conversion and current library values independently of StatCan", () => {
  assert.ok(
    Math.abs(customPrice(reference).price * 10 - 4.98 / 0.45359237) < 1e-10,
  );
  const b = customComparison(item, choice, reference)!;
  assert.equal(b.source, "custom");
  assert.equal(b.reference_month, null);
  assert.ok(b.percent_difference! < 0);
  assert.equal(
    customComparison(item, choice, { ...reference, price: 9 })!.source_price,
    9,
  );
  assert.equal(customComparison(item, choice, undefined), null);
  assert.equal(
    customComparison(item, choice, { ...reference, unit: "L" })!
      .percent_difference,
    null,
  );
  assert.equal(
    customComparison(
      { ...item, calc_unit: null, calc_unit_price: null },
      choice,
      reference,
    )!.flyer_price,
    null,
  );
  assert.equal(
    customPrice({ ...reference, price: 6, unit: "dozen" }).price,
    0.5,
  );
});

test("custom catalogs persist privately, reject stale writes and restore with stable linked IDs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "custom-price-profiles-"));
  const previous = process.env.USER_DB;
  process.env.USER_DB = path.join(dir, "user.db");
  let db = openUserDb();
  try {
    const first = profileHash(newProfile(db)),
      second = profileHash(newProfile(db));
    const value = JSON.stringify([reference]);
    writeUserData(db, first, [
      { key: CUSTOM_REFERENCES_KEY, value, version: 0 },
    ]);
    assert.equal(readUserData(db, second).records.length, 0);
    const exported = readUserData(db, first).records.map((r) => ({
      ...r,
      version: 0,
    }));
    writeUserData(db, second, exported);
    assert.equal(
      parseCustomReferences(readUserData(db, second).records[0].value)[0].id,
      reference.id,
    );
    writeUserData(db, first, [
      {
        key: CUSTOM_REFERENCES_KEY,
        value: JSON.stringify([{ ...reference, price: 6 }]),
        version: 1,
      },
    ]);
    assert.throws(
      () =>
        writeUserData(db, first, [
          {
            key: CUSTOM_REFERENCES_KEY,
            value: JSON.stringify([{ ...reference, price: 7 }]),
            version: 1,
          },
        ]),
      /changed in another tab/,
    );
    db.close();
    db = openUserDb();
    assert.equal(
      parseCustomReferences(readUserData(db, first).records[0].value)[0].price,
      6,
    );
    assert.equal(
      parseCustomReferences(readUserData(db, second).records[0].value)[0].price,
      reference.price,
    );
  } finally {
    db.close();
    if (previous === undefined) delete process.env.USER_DB;
    else process.env.USER_DB = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
