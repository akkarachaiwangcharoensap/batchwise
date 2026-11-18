import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getItem } from "../lib/query";
import { enrichmentStatus } from "../lib/enrichment";
import { GET, POST } from "../app/api/items/[id]/analysis/route";
import { POST as clear } from "../app/api/items/[id]/activity/route";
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

test("item actions enforce authorization, current identity, bounded scope and produce category", async () => {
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
