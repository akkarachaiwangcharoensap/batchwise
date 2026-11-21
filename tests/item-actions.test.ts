import Database from "better-sqlite3";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDb } from "../lib/db";
import { getItem, productEditIdentity } from "../lib/query";
import { enrichmentStatus } from "../lib/enrichment";
import { GET, POST } from "../app/api/items/[id]/analysis/route";
import { POST as clear } from "../app/api/items/[id]/activity/route";
import {
  GET as readDetails,
  PATCH as editDetails,
} from "../app/api/items/[id]/details/route";
import ExtractionBadge from "../components/ExtractionBadge";
import PriceTag from "../components/PriceTag";
import type { FlyerItem, ItemProvenance } from "../lib/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "item-actions-"));
execFileSync(path.resolve(".venv/bin/python"), [
  "-m",
  "tests.setup_fixture",
  dir,
]);
Object.assign(process.env, {
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  ENRICHMENT_RUNTIME_DIR: path.join(dir, "absent-runtime"),
  PIPELINE_PYTHON: path.resolve(".venv/bin/python"),
  PIPELINE_LOCAL_BOUND: "1",
  DATASET_REFRESH_ENABLED: "local",
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});
const context = (id = "1") => ({ params: Promise.resolve({ id }) });
const request = (body: unknown, origin = "http://localhost:3000") =>
  new Request("http://localhost:3000/api/items/1/analysis", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin },
    body: JSON.stringify(body),
  });

test("product detail writes use the same effective values as a fresh editor read", async () => {
  const id = "345";
  const endpoint = `http://localhost:3000/api/items/${id}/details`;
  const read = async () => {
    const response = await readDetails(new Request(endpoint), context(id));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return (await response.json()).item as FlyerItem;
  };
  const save = (saved: FlyerItem, fields: Record<string, unknown>) =>
    editDetails(
      new Request(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          key: saved.product_correction!.identity,
          revision: saved.product_correction!.revision,
          fields,
        }),
      }),
      context(id),
    );
  const original = await read();
  const description = "Produit du Canada\nKeep refrigerated";
  const written = await save(original, {
    name: "Edited apples",
    brand: "Test orchard",
    description,
    quantity: { text: "2,5 kg", mode: "rate" },
  });
  assert.equal(written.status, 200);
  const saved = (await written.json()).item as FlyerItem;
  assert.equal(saved.description, description);
  assert.equal(saved.brand, "Test orchard");
  assert.equal(saved.name, "Edited apples");
  assert.deepEqual(saved.product_correction?.quantity, {
    text: "2.5 kg",
    mode: "rate",
    unit: "per_100g",
    divisor: 25,
  });
  assert.deepEqual(await read(), saved);

  assert.equal(
    (await save(original, { description: "Concurrent edit" })).status,
    409,
  );
  assert.equal((await read()).description, description);
  assert.equal((await save(saved, { description: "", brand: "" })).status, 200);
  const cleared = await read();
  assert.equal(cleared.description, "");
  assert.equal(cleared.brand, "");
  assert.equal(cleared.name, saved.name);
  assert.deepEqual(
    cleared.product_correction?.quantity,
    saved.product_correction?.quantity,
  );

  assert.equal(
    (
      await save(cleared, {
        name: null,
        brand: null,
        description: null,
        quantity: null,
      })
    ).status,
    200,
  );
  const restored = await read();
  assert.equal(restored.name, original.name);
  assert.equal(restored.brand, original.brand);
  assert.equal(restored.description, original.description);
  assert.equal(restored.calc_basis, original.calc_basis);
  assert.equal(restored.price, original.price);
});

test("an open SQLite connection sees corrections refreshed by another route module", () => {
  const identity = productEditIdentity(344)!;
  const db = getDb();
  const read = db.prepare("SELECT product_patch(?,?,?) AS patch");
  const args = [identity.key, identity.price_key, identity.source_hash];
  assert.deepEqual(read.get(...args), { patch: null });
  const file = path.join(dir, "state", "product-details.json");
  const overlay = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { version: 1, offers: {} };
  overlay.offers[identity.key] = {
    price_key: identity.price_key,
    source_hash: identity.source_hash,
    revision: "1".repeat(32),
    manual: { description: "Updated from another route" },
    ai: {},
  };
  fs.writeFileSync(file, JSON.stringify(overlay));
  const load = createRequire(path.resolve("package.json"));
  const modulePath = load.resolve("./lib/product-details.ts");
  const initial = load.cache[modulePath];
  delete load.cache[modulePath];
  try {
    load(modulePath).refreshProductDetails();
    const { patch } = read.get(...args) as { patch: string };
    assert.equal(JSON.parse(patch).description, "Updated from another route");
    assert.deepEqual(db.prepare("SELECT product_patch_ids() AS ids").get(), {
      ids: JSON.stringify([JSON.parse(identity.key)[1]]),
    });
  } finally {
    if (initial) load.cache[modulePath] = initial;
  }
});

test("item actions enforce authorization, current identity, bounded scope and category eligibility", async () => {
  const item = getItem(1)!;
  assert.equal(
    (
      await POST(
        request(
          { action: "restart", key: item.category_key },
          "https://evil.test",
        ),
        context(),
      )
    ).status,
    403,
  );
  assert.equal(
    (await POST(request({ action: "restart", key: "stale" }), context()))
      .status,
    409,
  );
  assert.equal(
    (
      await POST(
        request({
          action: "restart",
          key: item.category_key,
          url: "https://evil.test",
        }),
        context(),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await POST(
        request({ action: "restart", key: "x".repeat(9000) }),
        context(),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await POST(
        request({ action: "restart", key: item.category_key }),
        context(),
      )
    ).status,
    503,
  );
  fs.writeFileSync(
    process.env.FLYER_CATEGORY_OVERRIDES!,
    JSON.stringify({
      version: 1,
      entries: [
        {
          key: item.category_key,
          category: "bakery",
          updated_at: "2026-11-17T12:00:00Z",
        },
      ],
    }),
  );
  assert.equal(
    (
      await POST(
        request({ action: "restart", key: item.category_key }),
        context(),
      )
    ).status,
    409,
  );
  assert.equal(
    (await GET(new Request("http://localhost:3000"), context("0"))).status,
    400,
  );
  assert.equal(
    (await GET(new Request("http://localhost:3000"), context("99999"))).status,
    404,
  );
});

test("expired, future and undated parent flyers cannot queue analysis even with active item dates", async () => {
  const source = new Database(process.env.FLYER_DB!);
  const row = source
    .prepare(
      `SELECT f.id, f.valid_from, f.valid_to,
    i.valid_from AS item_from, i.valid_to AS item_to FROM items i
    JOIN flyers f ON f.id=i.flyer_id WHERE i.id=2`,
    )
    .get() as {
    id: number;
    valid_from: string;
    valid_to: string;
    item_from: string | null;
    item_to: string | null;
  };
  try {
    source
      .prepare(
        "UPDATE items SET valid_from='2000-01-01',valid_to='2099-01-01' WHERE id=2",
      )
      .run();
    for (const [first, last] of [
      ["2000-01-01", "2000-01-02"],
      ["2098-01-01", "2099-01-01"],
      [null, null],
    ]) {
      source
        .prepare("UPDATE flyers SET valid_from=?,valid_to=? WHERE id=?")
        .run(first, last, row.id);
      const item = getItem(2)!;
      for (const action of ["restart", "resume"]) {
        const response = await POST(
          request({
            action,
            key: item.category_key,
            province: "ON",
            restoreRemovedReference: true,
          }),
          context("2"),
        );
        assert.equal(response.status, 409);
        assert.match((await response.json()).error, /active, non-expired/);
      }
      const status = await GET(
        new Request("http://localhost:3000"),
        context("2"),
      );
      assert.match(
        (await status.json()).ineligibleReason,
        /active, non-expired/,
      );
    }
  } finally {
    source
      .prepare("UPDATE flyers SET valid_from=?,valid_to=? WHERE id=?")
      .run(row.valid_from, row.valid_to, row.id);
    source
      .prepare("UPDATE items SET valid_from=?,valid_to=? WHERE id=2")
      .run(row.item_from, row.item_to);
    source.close();
  }
});

test("all five supported grocery categories pass item API eligibility", async () => {
  const source = new Database(process.env.FLYER_DB!);
  const original = (
    source.prepare("SELECT category FROM items WHERE id=2").get() as {
      category: string;
    }
  ).category;
  try {
    for (const category of ["meat", "seafood", "dairy_eggs", "canned_jarred"]) {
      source.prepare("UPDATE items SET category=? WHERE id=2").run(category);
      const item = getItem(2)!;
      const status = await GET(
        new Request("http://localhost:3000"),
        context("2"),
      );
      assert.equal((await status.json()).ineligibleReason, null);
      // The fixture has no model assets; category eligibility passes before setup is checked.
      const response = await POST(
        request({ action: "restart", key: item.category_key }),
        context("2"),
      );
      assert.equal(response.status, 503);
      assert.doesNotMatch(
        (await response.json()).error,
        /category isn’t included/,
      );
    }
  } finally {
    source.prepare("UPDATE items SET category=? WHERE id=2").run(original);
    source.close();
  }
});

test("activity clearing works without model assets and does not create a false extraction result", async () => {
  const item = getItem(2)!;
  const before = fs.readFileSync(process.env.FLYER_DB!);
  assert.equal(
    (
      await clear(
        request({ key: item.category_key }, "https://evil.test"),
        context("2"),
      )
    ).status,
    403,
  );
  assert.equal(
    (await clear(request({ key: "stale" }), context("2"))).status,
    409,
  );
  const response = await clear(
    request({ key: item.category_key }),
    context("2"),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.cleared, true);
  assert.deepEqual(body.item.provenance.history, []);
  assert.equal(body.item.provenance.automatic, null);
  assert.equal(body.item.price, item.price);
  assert.deepEqual(fs.readFileSync(process.env.FLYER_DB!), before);
});

test("item and weekly status isolate scope and link to the blocking analysis", async () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const state = process.env.PIPELINE_STATE_DIR!;
  fs.mkdirSync(path.join(state, "jobs"), { recursive: true });
  fs.writeFileSync(
    path.join(state, "enrichment.active.json"),
    JSON.stringify({ id }),
  );
  fs.writeFileSync(
    path.join(state, "jobs", id + ".json"),
    JSON.stringify({
      id,
      dataset: "enrichment",
      status: "running",
      stage: "ocr",
      pid: process.pid,
      analysis_item_id: 2,
      analysis_item_key: "private identity",
    }),
  );
  assert.equal(enrichmentStatus().blocking_href, "/item/2#extraction-history");
  assert.equal(enrichmentStatus(1).job, null);
  const own = await GET(new Request("http://localhost:3000"), context("2"));
  const body = await own.json();
  assert.equal(body.job.analysis_item_id, 2);
  assert.equal(body.blocking_href, undefined);
  assert.doesNotMatch(
    JSON.stringify(body),
    /private identity|analysis_item_key/,
  );
  const item = getItem(3)!;
  assert.equal(
    (
      await POST(
        request({ action: "restart", key: item.category_key }),
        context("3"),
      )
    ).status,
    409,
  );
});

test("badges show only completed AI extraction and manual price labels", () => {
  const item = getItem(2)!;
  const render = (provenance?: ItemProvenance) =>
    renderToStaticMarkup(
      createElement(ExtractionBadge, { item: { ...item, provenance } }),
    );
  assert.equal(render(), "");
  for (const status of [
    "failed",
    "cancelled",
    "pending",
    "running",
    "skipped",
  ] as const)
    assert.equal(
      render({
        manual_fields: [],
        automatic: {
          issues_count: 0,
          status,
          stage: "ocr",
          updated_at: "2026-11-17",
        },
      } as ItemProvenance),
      "",
    );
  for (const status of ["extracted", "needs_review"] as const) {
    const markup = render({
      manual_fields: [],
      automatic: {
        issues_count: 0,
        status,
        stage: "validation",
        updated_at: "2026-11-17",
      },
    } as ItemProvenance);
    assert.match(markup, />AI extracted</);
    assert.doesNotMatch(markup, /Rule|Source data|Flagged|verified/);
  }
  assert.match(
    renderToStaticMarkup(
      createElement(PriceTag, {
        item: { ...item, price_basis: "manual" } as FlyerItem,
      }),
    ),
    /Manual price/,
  );
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(PriceTag, { item })),
    /Manual price/,
  );
});
