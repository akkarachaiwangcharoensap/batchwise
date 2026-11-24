import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { choiceKey, type PersonalChoice } from "../lib/benchmark-display";
import { lookupBenchmark } from "../lib/benchmark-lookup";
import { referenceComparison } from "../lib/reference-comparison";
import {
  getItem,
  runQuery,
  parseFilters,
  averageComparisonCacheStats,
} from "../lib/query";
import {
  newProfile,
  openUserDb,
  profileHash,
  readUserData,
  writeUserData,
  UserDataError,
} from "../lib/user-data/server";
import { PROVINCE_KEY } from "../lib/user-data/contract";
import {
  CUSTOM_REFERENCES_KEY,
  type CustomReference,
} from "../lib/custom-references";
import { datasetMeta } from "../lib/benchmark";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shared-comparisons-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
Object.assign(process.env, {
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  USER_DB: path.join(dir, "user.db"),
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
});

test("editing or deleting a selected custom point updates shared snapshots without sharing the private library", () => {
  const db = openUserDb();
  try {
    const owner = profileHash(newProfile(db)),
      reader = profileHash(newProfile(db));
    const item = getItem(3, "", "ON")!;
    const key = choiceKey(item);
    const reference: CustomReference = {
      id: "custom:shared-test",
      name: "Apple estimate",
      price: 5,
      quantity: 1,
      unit: "kg",
      date: "",
      area: "",
      notes: "",
    };
    const library = JSON.stringify([reference]);
    const choice: PersonalChoice = {
      referenceMode: "manual",
      source: "custom",
      productId: reference.id,
      customReference: reference,
      kind: "approximate",
      quantity: "",
      quantityUnit: "kg",
      pricingMode: "stored",
      generation: "",
      benchmark: null,
    };
    writeUserData(db, owner, [
      { key: CUSTOM_REFERENCES_KEY, version: 0, value: library },
      { key, version: 0, value: JSON.stringify(choice) },
    ]);
    writeUserData(db, owner, [
      {
        key: CUSTOM_REFERENCES_KEY,
        version: 1,
        value: JSON.stringify([{ ...reference, price: 8 }]),
      },
    ]);
    assert.equal(
      readUserData(db, reader).records.find(
        (row) => row.key === CUSTOM_REFERENCES_KEY,
      ),
      undefined,
    );
    assert.equal(
      JSON.parse(
        readUserData(db, reader).records.find((row) => row.key === key)!.value!,
      ).customReference.price,
      8,
    );
    assert.equal(getItem(3, "", "ON")?.benchmark?.source_price, 8);
    writeUserData(db, owner, [
      { key: CUSTOM_REFERENCES_KEY, version: 2, value: "[]" },
    ]);
    assert.equal(
      JSON.parse(
        readUserData(db, reader).records.find((row) => row.key === key)!.value!,
      ).productId,
      "",
    );
    assert.equal(getItem(3, "", "ON")?.benchmark?.product_id, null);
  } finally {
    db.close();
  }
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("canonical reference edits and removals reach all profiles, item API data and Browse filters", () => {
  const db = openUserDb();
  try {
    const first = profileHash(newProfile(db)),
      second = profileHash(newProfile(db));
    const item = getItem(2, "", "ON")!;
    const key = choiceKey(item);
    const quote = lookupBenchmark(item, "21", "", "ON", false)!;
    const choice: PersonalChoice = {
      referenceMode: "manual",
      source: "statscan",
      productId: "21",
      kind: "approximate",
      quantity: "500",
      quantityUnit: "g",
      pricingMode: "package",
      generation: quote.generation,
      benchmark: referenceComparison(item, quote, {
        quantity: "500",
        quantityUnit: "g",
        pricingMode: "package",
      }),
    };
    writeUserData(db, first, [
      { key, version: 0, value: JSON.stringify(choice) },
      { key: PROVINCE_KEY, version: 0, value: "QC" },
    ]);
    assert.equal(
      readUserData(db, second).records.find((row) => row.key === key)?.value,
      JSON.stringify(choice),
    );
    assert.equal(
      readUserData(db, second).records.find((row) => row.key === PROVINCE_KEY),
      undefined,
    );
    assert.equal(getItem(2, "", "ON")?.benchmark?.flyer_price, 0.4);
    const generationBeforePreferences = datasetMeta().generation;
    writeUserData(db, second, [{ key: PROVINCE_KEY, version: 0, value: "ON" }]);
    getItem(2, "", "ON");
    assert.equal(datasetMeta().generation, generationBeforePreferences);
    const removed = JSON.stringify({
      ...choice,
      source: "none",
      productId: "",
      benchmark: null,
    });
    writeUserData(db, second, [{ key, version: 1, value: removed }]);
    assert.equal(getItem(2, "", "ON")?.benchmark?.product_id, null);
    const list = runQuery(
      parseFilters(
        new URLSearchParams(
          "benchmark=1&benchmark_confidence=all&province=ON&limit=200",
        ),
      ),
    );
    assert.ok(!list.items.some((row) => row.item_id === 2));
    assert.throws(
      () =>
        writeUserData(db, first, [
          { key, version: 1, value: JSON.stringify(choice) },
        ]),
      UserDataError,
    );
    assert.equal(
      readUserData(db, first).records.find((row) => row.key === key)?.value,
      removed,
    );
    writeUserData(db, first, [
      {
        key,
        version: 2,
        value: JSON.stringify({
          ...choice,
          referenceMode: "automatic",
          assumed: false,
        }),
      },
    ]);
    assert.equal(getItem(2, "", "ON")?.benchmark?.flyer_price, 0.4);
  } finally {
    db.close();
  }
});

test("average direction uses selected Custom prices before pagination and excludes equal or removed references", () => {
  const db = openUserDb();
  try {
    const owner = profileHash(newProfile(db));
    const item = getItem(2, "", "ON")!;
    const key = choiceKey(item);
    const reference: CustomReference = {
      id: "custom:direction",
      name: "Apples",
      price: 1,
      quantity: 1,
      unit: "kg",
      date: "",
      area: "",
      notes: "",
    };
    const choice: PersonalChoice = {
      referenceMode: "manual",
      source: "custom",
      productId: reference.id,
      customReference: reference,
      kind: "approximate",
      quantity: "1",
      quantityUnit: "kg",
      pricingMode: "package",
      generation: "",
      benchmark: null,
    };
    const save = (value: PersonalChoice) => {
      const version =
        readUserData(db, owner).records.find((record) => record.key === key)
          ?.version ?? 0;
      writeUserData(db, owner, [
        { key, version, value: JSON.stringify(value) },
      ]);
    };
    save(choice);
    const buildsBefore = averageComparisonCacheStats().builds;
    const above = runQuery(
      parseFilters(new URLSearchParams("average=above&province=ON&limit=1")),
    );
    assert.equal(above.total, 1);
    assert.equal(above.items[0].item_id, 2);
    assert.equal(above.items[0].benchmark?.source, "custom");
    assert.equal(
      runQuery(
        parseFilters(
          new URLSearchParams(
            "average=above&province=ON&sort=benchmark&limit=1",
          ),
        ),
      ).items[0].item_id,
      2,
    );
    assert.ok(
      !runQuery(
        parseFilters(new URLSearchParams("average=below&province=ON")),
      ).items.some((row) => row.item_id === 2),
    );
    save({ ...choice, customReference: { ...reference, price: 2.04 } });
    assert.equal(averageComparisonCacheStats().builds, buildsBefore + 1);
    assert.ok(
      runQuery(
        parseFilters(
          new URLSearchParams("average=below&province=ON&limit=200"),
        ),
      ).items.some((row) => row.item_id === 2),
    );
    save({ ...choice, customReference: { ...reference, price: 2 } });
    assert.equal(averageComparisonCacheStats().builds, buildsBefore + 2);
    assert.equal(
      runQuery(parseFilters(new URLSearchParams("average=above&province=ON")))
        .total,
      0,
    );
    save({
      ...choice,
      source: "none",
      productId: "",
      customReference: undefined,
    });
    assert.equal(
      runQuery(parseFilters(new URLSearchParams("average=above&province=ON")))
        .total,
      0,
    );
    assert.ok(
      runQuery(
        parseFilters(new URLSearchParams("average=any&province=ON")),
      ).items.some((row) => row.item_id === 2),
    );
  } finally {
    db.close();
  }
});
