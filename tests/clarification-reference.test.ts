import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { getItem } from "../lib/query";
import { choiceKey, type PersonalChoice } from "../lib/benchmark-display";
import {
  CUSTOM_REFERENCES_KEY,
  type CustomReference,
} from "../lib/custom-references";
import type { AnalysisRecovery } from "../lib/analysis-recovery";
import { PROVINCE_KEY } from "../lib/user-data/contract";
import {
  newProfile,
  openUserDb,
  profileHash,
  readUserData,
  writeUserData,
} from "../lib/user-data/server";
import {
  prepareClarificationReference,
  saveClarificationReference,
  reconcileClarificationReference,
} from "../lib/user-data/clarification-reference";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarification-reference-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
fs.writeFileSync(
  path.join(dir, "seeds.json"),
  JSON.stringify({ overrides: [], aliases: {} }),
);
Object.assign(process.env, {
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  USER_DB: path.join(dir, "user.db"),
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  BENCHMARK_SEEDS: path.join(dir, "seeds.json"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  fs.rmSync(path.join(dir, "state", "product-details.json"), { force: true });
  const db = openUserDb();
  db.exec(
    "DELETE FROM reference_replacements; DELETE FROM analysis_reference_history; DELETE FROM user_records",
  );
  db.close();
});

test("reference identity can be selected without inventing missing flyer quantities", async () => {
  const source = new Database(process.env.FLYER_DB!);
  const original = source
    .prepare(
      "SELECT calc_unit,calc_unit_price,calc_basis FROM items WHERE id=2",
    )
    .get() as Record<string, unknown>;
  source
    .prepare(
      "UPDATE items SET calc_unit=NULL,calc_unit_price=NULL,calc_basis=NULL WHERE id=2",
    )
    .run();
  const c = context("Apples");
  try {
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.source,
      "statscan",
    );
    assert.equal(c.selected()?.benchmark?.status, "not_comparable");
    assert.equal(c.selected()?.benchmark?.flyer_price, null);
    assert.equal(c.selected()?.assumed, false);
  } finally {
    c.db.close();
    source
      .prepare(
        "UPDATE items SET calc_unit=@calc_unit,calc_unit_price=@calc_unit_price,calc_basis=@calc_basis WHERE id=2",
      )
      .run(original);
    source.close();
  }
});

test("manual product edits after completion are kept even for a field corrected by clarification", async () => {
  const c = context("Apples");
  try {
    const source = new Database(process.env.FLYER_DB!, { readonly: true });
    const hash = (
      source.prepare("SELECT content_hash FROM items WHERE id=2").get() as {
        content_hash: string;
      }
    ).content_hash;
    source.close();
    fs.writeFileSync(
      path.join(dir, "state", "product-details.json"),
      JSON.stringify({
        version: 1,
        offers: {
          [c.item.category_key!]: {
            price_key: c.item.price_key,
            source_hash: hash,
            revision: "d".repeat(32),
            manual: { name: "Pears" },
            ai: {},
          },
        },
      }),
    );
    c.recovery.clarified_fields = ["name"];
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.status,
      "kept",
    );
    assert.equal(c.selected(), null);
  } finally {
    c.db.close();
  }
});
const custom = (
  name: string,
  id = "custom:test",
  unit: CustomReference["unit"] = "kg",
): CustomReference => ({
  id,
  name,
  price: 5,
  quantity: 1,
  unit,
  date: "2026-11-01",
  area: "Ontario",
  notes: "Selected estimate",
});
function context(query: string, references: CustomReference[] = []) {
  const db = openUserDb();
  const profile = profileHash(newProfile(db));
  if (references.length)
    writeUserData(db, profile, [
      {
        key: CUSTOM_REFERENCES_KEY,
        version: 0,
        value: JSON.stringify(references),
      },
    ]);
  const item = getItem(2, "", "ON")!;
  const description = `Reference: ${query}`;
  const intent = prepareClarificationReference(
    db,
    profile,
    item,
    description,
    "",
    "ON",
  )!;
  const job = randomUUID();
  const revision = "c".repeat(64);
  saveClarificationReference(db, profile, intent, job, revision);
  const jobFile = path.join(dir, "state", "jobs", `${job}.json`);
  fs.mkdirSync(path.dirname(jobFile), { recursive: true });
  fs.writeFileSync(
    jobFile,
    JSON.stringify({
      id: job,
      dataset: "enrichment",
      status: "done",
      stage: "done",
      analysis_recovery: {
        item_id: 2,
        revision,
        scope: "weekly",
        snapshot: "a".repeat(64),
      },
      result: { enrichment_status: "done", snapshot: "a".repeat(64) },
    }),
  );
  const recovery: AnalysisRecovery = {
    scope: "weekly",
    snapshot: "a".repeat(64),
    item_id: 2,
    key: item.category_key!,
    status: "checks_passed",
    revision,
    clarification: description,
    reference_query: query,
    clarification_applied: true,
    clarified_fields: [],
    review: [],
  };
  const selected = () => {
    const raw = readUserData(db, profile).records.find(
      (row) => row.key === choiceKey(item),
    );
    return raw?.value ? (JSON.parse(raw.value) as PersonalChoice) : null;
  };
  return { db, profile, item, intent, job, jobFile, recovery, selected };
}

test("clarification prefers an existing Statistics Canada reference over a matching custom estimate", async () => {
  const c = context("Apples", [custom("Apples")]);
  try {
    const result = await reconcileClarificationReference(
      c.db,
      c.profile,
      c.recovery,
    );
    assert.equal(result?.status, "updated");
    assert.equal(result?.source, "statscan");
    assert.equal(c.selected()?.source, "statscan");
    assert.equal(c.selected()?.customReference, undefined);
    assert.equal(c.selected()?.assumed, false);
    assert.equal(c.selected()?.kind, "approximate");
  } finally {
    c.db.close();
  }
});

test("custom fallback persists only the selected snapshot and is idempotent", async () => {
  const c = context("Mini cucumbers", [
    custom("Mini cucumbers"),
    custom("Private unrelated label", "custom:private"),
  ]);
  try {
    const first = await reconcileClarificationReference(
      c.db,
      c.profile,
      c.recovery,
    );
    assert.equal(first?.source, "custom");
    assert.equal(c.selected()?.customReference?.name, "Mini cucumbers");
    assert.doesNotMatch(JSON.stringify(c.selected()), /Private unrelated/);
    assert.deepEqual(
      await reconcileClarificationReference(c.db, c.profile, c.recovery),
      first,
    );
    assert.equal(
      (
        c.db
          .prepare("SELECT COUNT(*) AS n FROM analysis_reference_history")
          .get() as { n: number }
      ).n,
      1,
    );
    assert.equal(c.selected()?.pricingMode, "stored");
  } finally {
    c.db.close();
  }
});

test("missing references request review without creating a reference or choice", async () => {
  const c = context("Unicorn fruit");
  try {
    const result = await reconcileClarificationReference(
      c.db,
      c.profile,
      c.recovery,
    );
    assert.equal(result?.status, "review");
    assert.match(
      result!.reason,
      /No matching Statistics Canada or saved custom reference exists/,
    );
    assert.equal(c.selected(), null);
  } finally {
    c.db.close();
  }
});

test("a later reference removal is reflected without reapplying an old clarification", async () => {
  const c = context("Apples");
  try {
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.source,
      "statscan",
    );
    writeUserData(c.db, c.profile, [
      {
        key: choiceKey(c.item),
        version: 1,
        value: JSON.stringify({
          source: "none",
          referenceMode: "manual",
          productId: "",
          kind: "approximate",
          quantity: "",
          quantityUnit: "kg",
          generation: "",
          benchmark: null,
        }),
      },
    ]);
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.status,
      "kept",
    );
    assert.equal(c.selected()?.productId, "");
  } finally {
    c.db.close();
  }
});

test("ambiguous custom categories and incompatible units never select an arbitrary reference", async () => {
  for (const refs of [
    [custom("Mini cucumbers"), custom("Mini cucumbers", "custom:second")],
    [custom("Mini cucumbers", "custom:volume", "L")],
  ]) {
    const c = context("Mini cucumbers", refs);
    try {
      const result = await reconcileClarificationReference(
        c.db,
        c.profile,
        c.recovery,
      );
      assert.equal(result?.status, "review");
      assert.match(
        result!.reason,
        refs.length === 2 ? /More than one/ : /units do not match/,
      );
      assert.equal(c.selected(), null);
    } finally {
      c.db.close();
    }
  }
});

test("fallback cannot read another browser profile's custom library", async () => {
  const c = context("Mini cucumbers");
  try {
    const other = profileHash(newProfile(c.db));
    writeUserData(c.db, other, [
      {
        key: CUSTOM_REFERENCES_KEY,
        version: 0,
        value: JSON.stringify([custom("Mini cucumbers")]),
      },
    ]);
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.status,
      "review",
    );
    assert.equal(c.selected(), null);
  } finally {
    c.db.close();
  }
});

test("a running job stays pending and completion is bound to its submitted revision", async () => {
  const c = context("Apples");
  try {
    const job = JSON.parse(fs.readFileSync(c.jobFile, "utf8"));
    fs.writeFileSync(c.jobFile, JSON.stringify({ ...job, status: "running" }));
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.status,
      "pending",
    );
    assert.equal(c.selected(), null);
    fs.writeFileSync(
      c.jobFile,
      JSON.stringify({
        ...job,
        analysis_recovery: {
          ...job.analysis_recovery,
          revision: "d".repeat(64),
        },
      }),
    );
    assert.equal(
      (await reconcileClarificationReference(c.db, c.profile, c.recovery))
        ?.status,
      "review",
    );
    assert.equal(c.selected(), null);
  } finally {
    c.db.close();
  }
});

test("newer reference, area or library changes are kept", async () => {
  for (const key of ["choice", "area", "library"]) {
    const c = context("Mini cucumbers", [custom("Mini cucumbers")]);
    try {
      const change =
        key === "area"
          ? { key: PROVINCE_KEY, version: 0, value: "BC" }
          : key === "library"
            ? {
                key: CUSTOM_REFERENCES_KEY,
                version: 1,
                value: JSON.stringify([custom("Mini cucumbers", "custom:new")]),
              }
            : {
                key: choiceKey(c.item),
                version: 0,
                value: JSON.stringify({
                  source: "none",
                  referenceMode: "manual",
                  productId: "",
                  kind: "approximate",
                  quantity: "",
                  quantityUnit: "kg",
                  generation: "",
                  benchmark: null,
                }),
              };
      writeUserData(c.db, c.profile, [change]);
      assert.equal(
        (await reconcileClarificationReference(c.db, c.profile, c.recovery))
          ?.status,
        "kept",
      );
      assert.equal(c.selected()?.productId ?? "", "");
    } finally {
      c.db.close();
    }
  }
});
