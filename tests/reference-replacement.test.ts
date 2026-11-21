import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { NextRequest } from "next/server";
import {
  GET as analysisStatus,
  POST as startAnalysis,
} from "../app/api/items/[id]/analysis/route";
import {
  GET as profileSnapshot,
  PATCH as patchProfile,
} from "../app/api/user-data/route";
import {
  GET as getHistory,
  DELETE as deleteHistory,
} from "../app/api/items/[id]/reference-history/route";
import { choiceKey, type PersonalChoice } from "../lib/benchmark-display";
import { lookupBenchmark } from "../lib/benchmark-lookup";
import { browseComparison } from "../lib/browse-comparison";
import { CUSTOM_REFERENCES_KEY } from "../lib/custom-references";
import { getItem } from "../lib/query";
import { PROVINCE_KEY } from "../lib/user-data/contract";
import {
  prepareReferenceReplacement,
  referenceReplacementStatus,
  removedReferenceVersion,
  restoreReferenceForAnalysis,
  saveReferenceReplacement,
} from "../lib/user-data/reference-replacement";
import {
  newProfile,
  openUserDb,
  PROFILE_COOKIE,
  profileHash,
  readUserData,
  writeUserData,
  SHARED_ITEM_PROFILE,
} from "../lib/user-data/server";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reference-replacement-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
const state = path.join(dir, "state");
Object.assign(process.env, {
  PIPELINE_STATE_DIR: state,
  USER_DB: path.join(dir, "user.db"),
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  const db = openUserDb();
  db.prepare("DELETE FROM user_records WHERE profile_id=?").run(
    SHARED_ITEM_PROFILE,
  );
  db.prepare("DELETE FROM analysis_reference_history WHERE profile_id=?").run(
    SHARED_ITEM_PROFILE,
  );
  db.close();
});

const item = getItem(2, "", "ON")!;
const key = choiceKey(item);
const productId = item.benchmark!.product_id!;
const quote = lookupBenchmark(item, productId, "", "ON", false)!;
const catalogSeries = quote.selected!.original_label;
const source = new Database(process.env.FLYER_DB!, { readonly: true });
const sourceHash = (
  source
    .prepare("SELECT content_hash FROM items WHERE id=?")
    .get(item.item_id) as { content_hash: string }
).content_hash;
source.close();

const savedCustom: PersonalChoice = {
  referenceMode: "manual",
  source: "custom",
  productId: "custom:test",
  kind: "approximate",
  quantity: "5",
  quantityUnit: "kg",
  generation: "",
  pricingMode: "package",
  benchmark: null,
};
const snapshot = "a".repeat(64);
const offerRevision = "b".repeat(32);
const customLibrary = JSON.stringify([
  {
    id: savedCustom.productId,
    name: "My apple reference",
    price: 5,
    quantity: 1,
    unit: "kg",
    date: "",
    area: "",
    notes: "",
  },
]);
const context = { params: Promise.resolve({ id: "2" }) };

function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

function evidence({
  eligible = true,
  auditSnapshot = snapshot,
  generation = quote.generation,
} = {}) {
  writeJson(path.join(state, "product-details.json"), {
    version: 1,
    offers: {
      [item.category_key!]: {
        manual: {},
        ai: { description: "Grown in Canada" },
        revision: offerRevision,
        price_key: item.price_key,
        source_hash: sourceHash,
        reference: {
          product_id: productId,
          series: catalogSeries,
          generation,
          unit: item.calc_unit,
          category: "produce",
          offer_revision: offerRevision,
          replacement_eligible: eligible,
        },
      },
    },
  });
  const auditKey = createHash("sha256")
    .update(item.category_key!)
    .digest("hex");
  writeJson(
    path.join(state, "enrichment", "item-history", auditKey + ".json"),
    {
      identity: item.category_key,
      source_hash: sourceHash,
      source_price: item.source_price ?? item.price,
      stage: "validation",
      outcome: "succeeded",
      updated_at: "2026-11-18T17:27:00Z",
      result: {
        status: "checks_passed",
        extracted_at: "2026-11-18T17:27:00Z",
        analysis_snapshot: auditSnapshot,
        fields: { category: "produce", product: "Apples 1 kg" },
        issues: [],
        application: { changes: [], review: [], reference_status: "confirmed" },
      },
    },
  );
}

function job(id: string, status: string) {
  writeJson(path.join(state, "jobs", id + ".json"), {
    id,
    status,
    dataset: "enrichment",
    analysis_item_id: item.item_id,
    result: { enrichment_status: status, snapshot },
  });
}

function profile(db: Database.Database) {
  const token = newProfile(db);
  const id = profileHash(token);
  writeUserData(db, id, [
    { key, version: 0, value: JSON.stringify(savedCustom) },
  ]);
  return { id, token };
}

function register(db: Database.Database, id: string) {
  const intent = prepareReferenceReplacement(db, id, item, "", "ON");
  assert.ok(intent);
  const jobId = randomUUID();
  saveReferenceReplacement(db, id, intent, jobId);
  return jobId;
}

function saved(db: Database.Database, id: string) {
  return readUserData(db, id).records.find((entry) => entry.key === key)!;
}

function request(endpoint: string, token: string) {
  return new NextRequest("http://localhost:3000/api/" + endpoint, {
    headers: { cookie: PROFILE_COOKIE + "=" + token },
  });
}

const historyEndpoint = "items/2/reference-history";
function patchRequest(token: string, changes: unknown) {
  return new NextRequest("http://localhost:3000/api/user-data", {
    method: "PATCH",
    headers: {
      cookie: PROFILE_COOKIE + "=" + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ changes }),
  });
}
function deleteRequest(
  token: string,
  event: string,
  origin = "http://localhost:3000",
) {
  return new Request("http://localhost:3000/api/" + historyEndpoint, {
    method: "DELETE",
    headers: {
      cookie: PROFILE_COOKIE + "=" + token,
      "Content-Type": "application/json",
      origin,
    },
    body: JSON.stringify({ key: item.product_correction!.identity, event }),
  });
}

test("a fresh verified run replaces the shared listing reference and survives reload", async () => {
  let db = openUserDb();
  const requesting = profile(db);
  const other = profile(db);
  writeUserData(db, requesting.id, [
    { key: CUSTOM_REFERENCES_KEY, version: 0, value: customLibrary },
  ]);
  db.close();
  const jobId = randomUUID();
  job(jobId, "running");
  const runtime = path.join(dir, "runtime");
  for (const name of [
    "verified-runtime.json",
    "SmolVLM-500M-Instruct-Q8_0.gguf",
    "tessdata/eng.traineddata",
    "tessdata/fra.traineddata",
  ]) {
    writeJson(path.join(runtime, name), {});
  }
  const worker = path.join(dir, "enqueue-fixture");
  fs.writeFileSync(
    worker,
    "#!/bin/sh\nprintf '%s\\n' '{\"id\":\"" + jobId + "\"}'\n",
    { mode: 0o700 },
  );
  Object.assign(process.env, {
    PIPELINE_PYTHON: worker,
    PIPELINE_LOCAL_BOUND: "1",
    DATASET_REFRESH_ENABLED: "local",
    ENRICHMENT_RUNTIME_DIR: runtime,
    ENRICHMENT_LLAMA_SERVER: worker,
  });
  const started = await startAnalysis(
    new Request("http://localhost:3000/api/items/2/analysis", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://localhost:3000",
        cookie: PROFILE_COOKIE + "=" + requesting.token,
      },
      body: JSON.stringify({
        key: item.category_key,
        action: "restart",
        postal: "",
        province: "ON",
      }),
    }),
    context,
  );
  const startedBody = await started.json();
  assert.equal(started.status, 202, JSON.stringify(startedBody));
  assert.equal(startedBody.referenceReplacement.status, "pending");
  const before = await profileSnapshot(request("user-data", requesting.token));
  assert.equal(before.status, 200);
  assert.equal(
    JSON.parse(
      (await before.json()).records.find(
        (entry: { key: string }) => entry.key === key,
      ).value,
    ).productId,
    savedCustom.productId,
  );
  const waiting = await analysisStatus(
    request("items/2/analysis", requesting.token),
    context,
  );
  assert.equal((await waiting.json()).referenceReplacement.status, "pending");
  assert.equal(waiting.headers.get("vary"), "Cookie");
  evidence();
  job(jobId, "done");
  assert.equal(
    (await profileSnapshot(request("user-data", requesting.token))).status,
    200,
  );
  db = openUserDb();
  try {
    const replaced = saved(db, requesting.id);
    const choice = JSON.parse(replaced.value!) as PersonalChoice;
    assert.equal(replaced.version, 2);
    assert.equal(choice.referenceMode, "automatic");
    assert.equal(choice.productId, productId);
    assert.equal(choice.quantity, "");
    assert.equal(choice.offerRevision, offerRevision);
    assert.equal(choice.benchmark?.method, "verified_analysis");
    assert.deepEqual(
      referenceReplacementStatus(db, requesting.id, item.item_id),
      {
        status: "updated",
        before: "My apple reference",
        after: catalogSeries,
      },
    );
    assert.equal(
      readUserData(db, requesting.id).records.find(
        (entry) => entry.key === CUSTOM_REFERENCES_KEY,
      )?.value,
      customLibrary,
    );
    const current = getItem(item.item_id, "", "ON")!;
    assert.equal(current.description, "Grown in Canada");
    assert.equal(
      browseComparison(current, choice, quote.generation, "ON")?.method,
      "verified_analysis",
    );
    assert.equal(JSON.parse(saved(db, other.id).value!).productId, productId);
    const otherStatus = await analysisStatus(
      request("items/2/analysis", other.token),
      context,
    );
    assert.equal((await otherStatus.json()).referenceReplacement, undefined);
    await profileSnapshot(request("user-data", requesting.token));
    assert.equal(saved(db, requesting.id).version, 2);
    const log = await getHistory(
      request(historyEndpoint, requesting.token),
      context,
    );
    assert.equal(log.headers.get("vary"), "Cookie");
    const { events } = await log.json();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].changes[0], {
      field: "reference",
      before: "My apple reference",
      after: catalogSeries,
    });
    const unrelated = await getHistory(
      request(historyEndpoint, other.token),
      context,
    );
    assert.deepEqual((await unrelated.json()).events, events);
    assert.equal(
      (
        await deleteHistory(
          deleteRequest(requesting.token, events[0].id, "https://example.test"),
          context,
        )
      ).status,
      403,
    );
    const deleted = await deleteHistory(
      deleteRequest(requesting.token, events[0].id),
      context,
    );
    assert.deepEqual((await deleted.json()).events, []);
    assert.deepEqual(
      (
        await (
          await getHistory(request(historyEndpoint, requesting.token), context)
        ).json()
      ).events,
      [],
    );
    assert.equal(saved(db, requesting.id).value, replaced.value);
  } finally {
    db.close();
  }
});

test("restoring suggestions at analysis start records the change and supports clearing the log", async () => {
  const db = openUserDb();
  try {
    const { id, token } = profile(db);
    const removed = { ...savedCustom, productId: "", source: "none" };
    writeUserData(db, id, [
      { key, value: JSON.stringify(removed), version: 1 },
    ]);
    assert.equal(removedReferenceVersion(db, id, item), 2);
    const jobId = randomUUID();
    assert.equal(restoreReferenceForAnalysis(db, id, item, jobId, 2), true);
    assert.equal(restoreReferenceForAnalysis(db, id, item, jobId, 2), false);
    const response = await getHistory(request(historyEndpoint, token), context);
    const { events } = await response.json();
    assert.deepEqual(events[0].changes, [
      {
        field: "reference_mode",
        before: "Reference removed",
        after: "Automatic suggestions",
      },
    ]);
    const cleared = await deleteHistory(
      deleteRequest(token, "through:" + events[0].at),
      context,
    );
    assert.deepEqual((await cleared.json()).events, []);
    assert.equal(JSON.parse(saved(db, id).value!).referenceMode, "automatic");
  } finally {
    db.close();
  }
});

test("a removed reference stays removed until a completed run verifies a replacement", async () => {
  const db = openUserDb();
  try {
    const { id, token } = profile(db);
    const removed = JSON.stringify({
      ...savedCustom,
      productId: "",
      source: "none",
    });
    writeUserData(db, id, [{ key, version: 1, value: removed }]);
    const first = register(db, id);
    job(first, "queued");
    await profileSnapshot(request("user-data", token));
    assert.equal(saved(db, id).value, removed);
    evidence({ eligible: false });
    job(first, "done");
    await profileSnapshot(request("user-data", token));
    assert.equal(saved(db, id).value, removed);
    const verified = register(db, id);
    evidence();
    job(verified, "done");
    await profileSnapshot(request("user-data", token));
    assert.equal(JSON.parse(saved(db, id).value!).productId, productId);
    assert.equal(saved(db, id).version, 3);
  } finally {
    db.close();
  }
});

test("the prior saved outcome can be recovered once and stays deleted", async () => {
  const db = openUserDb();
  try {
    const { id, token } = profile(db);
    const jobId = register(db, id);
    writeUserData(db, id, [
      {
        key,
        version: 1,
        value: JSON.stringify({
          ...savedCustom,
          productId,
          referenceMode: "automatic",
        }),
      },
    ]);
    db.prepare(
      "UPDATE reference_replacements SET outcome=? WHERE profile_id=? AND job_id=?",
    ).run(
      JSON.stringify({
        status: "updated",
        before: "Previous reference",
        after: catalogSeries,
      }),
      id,
      jobId,
    );
    const history = await getHistory(request(historyEndpoint, token), context);
    const { events } = await history.json();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].changes[0], {
      field: "reference",
      before: "Previous reference",
      after: catalogSeries,
    });
    await deleteHistory(deleteRequest(token, events[0].id), context);
    assert.deepEqual(
      (
        await (
          await getHistory(request(historyEndpoint, token), context)
        ).json()
      ).events,
      [],
    );
  } finally {
    db.close();
  }
});

test("manual item edits are shared while reference area preferences remain private", async () => {
  const db = openUserDb();
  try {
    const { id, token } = profile(db);
    const other = profile(db);
    const itemEdit = {
      itemId: item.item_id,
      identity: item.product_correction!.identity,
    };
    const updated = {
      ...savedCustom,
      quantity: "3",
      quantityUnit: "lb",
      kind: "exact",
    };
    const choiceEdit = {
      key,
      version: 1,
      value: JSON.stringify(updated),
      itemEdit,
    };
    const entries = () =>
      getHistory(request(historyEndpoint, token), context).then(
        async (response) => (await response.json()).events,
      );
    assert.equal(
      (await patchProfile(patchRequest(token, [choiceEdit]))).status,
      200,
    );
    assert.equal(
      (await patchProfile(patchRequest(token, [choiceEdit]))).status,
      200,
    );
    assert.equal(
      (
        await patchProfile(
          patchRequest(token, [
            {
              ...choiceEdit,
              version: 2,
              value: JSON.stringify({ ...updated, generation: "refresh" }),
            },
          ]),
        )
      ).status,
      200,
    );
    const [event, ...duplicates] = await entries();
    assert.deepEqual(duplicates, []);
    assert.equal(event.actor, "manual");
    assert.deepEqual(event.changes, [
      { field: "reference_match", before: "Approximate", after: "Exact" },
      { field: "comparison_quantity", before: "5 kg", after: "3 lb" },
    ]);
    const areaEdit = {
      key: PROVINCE_KEY,
      version: 0,
      value: "QC",
      itemEdit: { ...itemEdit, previousArea: "ON" },
    };
    assert.equal(
      (await patchProfile(patchRequest(token, [areaEdit]))).status,
      200,
    );
    assert.deepEqual(
      (await entries()).find((row: { id: string }) => row.id !== event.id)
        .changes,
      [{ field: "reference_area", before: "Ontario", after: "Quebec" }],
    );
    const invalid = {
      ...choiceEdit,
      version: 3,
      itemEdit: { ...itemEdit, identity: "0".repeat(64) },
    };
    assert.equal(
      (await patchProfile(patchRequest(token, [invalid]))).status,
      409,
    );
    assert.equal(saved(db, id).version, 3);
    const reset = { key, version: 3, value: null, itemEdit };
    assert.equal(
      (await patchProfile(patchRequest(token, [reset]))).status,
      200,
    );
    assert.ok(
      (await entries()).some((row: typeof event) =>
        row.changes.some(
          (change: { field: string; after: string | null }) =>
            change.field === "reference_mode" &&
            change.after === "Automatic suggestions",
        ),
      ),
    );
    const sharedEvents = (
      await (
        await getHistory(request(historyEndpoint, other.token), context)
      ).json()
    ).events;
    assert.ok(sharedEvents.some((row: typeof event) => row.id === event.id));
    assert.ok(
      !sharedEvents.some((row: typeof event) =>
        row.changes.some(
          (change: { field: string }) => change.field === "reference_area",
        ),
      ),
    );
    assert.equal(saved(db, other.id).value, null);
    assert.equal(
      (await deleteHistory(deleteRequest(token, event.id), context)).status,
      200,
    );
    assert.equal((await entries()).length, 2);
    assert.equal(saved(db, id).value, null);
  } finally {
    db.close();
  }
});

for (const [reason, status, options] of [
  ["cancelled", "cancelled", {}],
  ["failed", "failed", {}],
  ["weak", "done", { eligible: false }],
  ["superseded", "done", { auditSnapshot: "b".repeat(64) }],
  ["catalog changed", "done", { generation: "old-generation" }],
] as const) {
  test(`a ${reason} run keeps the saved reference`, async () => {
    const db = openUserDb();
    try {
      const { token, id } = profile(db);
      const jobId = register(db, id);
      evidence(options);
      job(jobId, status);
      assert.equal(
        (await profileSnapshot(request("user-data", token))).status,
        200,
      );
      assert.equal(
        referenceReplacementStatus(db, id, item.item_id)?.status,
        "kept",
      );
      assert.equal(saved(db, id).version, 1);
    } finally {
      db.close();
    }
  });
}

for (const [reason, change] of [
  [
    "manual edit",
    {
      key,
      version: 1,
      value: JSON.stringify({ ...savedCustom, productId: "custom:new" }),
    },
  ],
  [
    "manual removal",
    {
      key,
      version: 1,
      value: JSON.stringify({ ...savedCustom, productId: "", source: "none" }),
    },
  ],
  ["area change", { key: PROVINCE_KEY, version: 0, value: "QC" }],
] as const) {
  test(`a newer ${reason} is preserved after a verified run`, async () => {
    const db = openUserDb();
    try {
      const { token, id } = profile(db);
      const jobId = register(db, id);
      writeUserData(db, id, [change]);
      evidence();
      job(jobId, "done");
      assert.equal(
        (await profileSnapshot(request("user-data", token))).status,
        200,
      );
      assert.equal(
        referenceReplacementStatus(db, id, item.item_id)?.status,
        "kept",
      );
      assert.equal(
        saved(db, id).value,
        change.key === key ? change.value : JSON.stringify(savedCustom),
      );
    } finally {
      db.close();
    }
  });
}
