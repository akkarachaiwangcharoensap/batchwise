import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { enrichmentStatus, enrichmentDownload } from "../lib/enrichment";
import { getJob } from "../lib/datasets/server";
import { GET, POST } from "../app/api/enrichment/route";
import { pipelinePython } from "../lib/pipeline-python";

const directory = fs.mkdtempSync(
  path.join(os.tmpdir(), "weekly-analysis-test-"),
);
process.env.PIPELINE_STATE_DIR = directory;
process.env.ENRICHMENT_RUNTIME_DIR = path.join(directory, "runtime");
process.env.PIPELINE_PYTHON = path.resolve(".venv/bin/python");
process.env.PIPELINE_LOCAL_BOUND = "1";
process.env.DATASET_REFRESH_ENABLED = "local";
const id = "12345678-1234-1234-1234-123456789abc";

function request(
  method: string,
  origin = "http://localhost:3000",
  body?: string,
) {
  return new Request("http://localhost:3000/api/enrichment", {
    method,
    headers: { host: "localhost:3000", origin },
    ...(body ? { body } : {}),
  });
}

test("weekly availability and status expose no paths or private job fields", () => {
  fs.mkdirSync(path.join(directory, "jobs"));
  fs.writeFileSync(
    path.join(directory, "enrichment.active.json"),
    JSON.stringify({ id }),
  );
  fs.writeFileSync(
    path.join(directory, "jobs", `${id}.json`),
    JSON.stringify({
      id,
      dataset: "enrichment",
      status: "failed",
      stage: "failed",
      message: "/secret/private/error",
      result: { snapshot: "private" },
      pid: 123,
      analysis: {
        week: "2026-11-12",
        total: 10,
        completed: 3,
        errors: 1,
        flagged: 1,
        checked: 1,
        cache_hits: 0,
        elapsed_seconds: 6,
        remaining_seconds: 14,
        snapshot: "private",
        outcome: "failed",
      },
      events: Array.from({ length: 35 }, (_, n) => ({
        at: String(n),
        stage: "ocr",
        message: "Reading item",
        file: "private",
      })),
    }),
  );
  const status = enrichmentStatus();
  assert.equal(status.enabled, false);
  assert.match(status.reason, /enrichment:setup/);
  const job = getJob(id)!;
  assert.equal(job.analysis?.completed, 3);
  assert.equal(job.events?.length, 30);
  assert.doesNotMatch(JSON.stringify(job), /secret|private|snapshot|"pid"/);
});

test("weekly start requires same-origin authorization and rejects browser-supplied scope", async () => {
  const crossOrigin = await POST(request("POST", "https://evil.example", "{}"));
  assert.equal(crossOrigin.status, 403);
  const injection = await POST(
    request("POST", undefined, '{"url":"https://example.com"}'),
  );
  assert.equal(injection.status, 400);
  const oversized = await POST(request("POST", undefined, "x".repeat(200)));
  assert.equal(oversized.status, 400);
  const missingRuntime = await POST(request("POST", undefined, "{}"));
  assert.equal(missingRuntime.status, 503);
  assert.match((await missingRuntime.json()).error, /enrichment:setup/);
});

test("download follows only the server pointer and requires authorization", async () => {
  const root = path.join(directory, "enrichment");
  const snapshot = "a".repeat(64);
  fs.mkdirSync(path.join(root, snapshot), { recursive: true });
  fs.writeFileSync(
    path.join(root, "latest.json"),
    JSON.stringify({ snapshot: "../../secret" }),
  );
  assert.throws(enrichmentDownload, /No weekly analysis/);
  fs.writeFileSync(
    path.join(root, "latest.json"),
    JSON.stringify({ snapshot }),
  );
  fs.writeFileSync(
    path.join(root, snapshot, "report.json"),
    JSON.stringify({
      total: 10,
      excluded_non_produce_count: 6,
      items: [{ fields: { category: "produce" }, review_required: true }],
      automatic_population_allowed: false,
      runtime: {
        backend: "cpu",
        text_only: true,
        log: "private-server.log",
        cpu_evidence: ["private"],
        cpu_verified: true,
      },
    }),
  );
  fs.writeFileSync(
    path.join(root, snapshot, "events.jsonl"),
    '{"stage":"ocr","message":"Reading item"}\n',
  );
  fs.mkdirSync(path.join(root, snapshot, "items"));
  fs.writeFileSync(
    path.join(root, snapshot, "items", `${"b".repeat(64)}.json`),
    JSON.stringify({ fields: { category: "produce" }, review_required: true }),
  );
  fs.writeFileSync(
    path.join(root, snapshot, "items", "unfinished.tmp"),
    "incomplete",
  );
  fs.appendFileSync(path.join(root, snapshot, "events.jsonl"), '{"stage":');
  const result = JSON.parse(enrichmentDownload());
  assert.equal(result.items.length, 1);
  assert.equal(result.excluded_non_produce_count, 6);
  assert.equal(result.review_required, true);
  assert.equal(result.items[0].review_required, undefined);
  assert.equal(
    JSON.parse(enrichmentDownload(true)).items[0].review_required,
    true,
  );
  assert.equal(result.automatic_population_allowed, false);
  assert.equal(result.runtime.text_only, true);
  assert.equal(result.events.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  const denied = await GET(
    new Request("http://localhost:3000/api/enrichment?download=results", {
      headers: { host: "localhost:3000", origin: "https://evil.example" },
    }),
  );
  assert.equal(denied.status, 403);
  const allowed = await GET(
    new Request("http://localhost:3000/api/enrichment?download=results", {
      headers: { host: "localhost:3000" },
    }),
  );
  assert.equal(allowed.status, 200);
  assert.match(allowed.headers.get("content-disposition")!, /attachment/);
  assert.equal(allowed.headers.get("cache-control"), "no-store");
});

test("job-specific cancellation is protected, idempotent and does not affect other jobs", async () => {
  const { POST: cancel } = await import("../app/api/enrichment/cancel/route");
  const file = path.join(directory, "jobs", `${id}.json`);
  const job = {
    id,
    dataset: "enrichment",
    status: "running",
    stage: "ocr",
    message: "Reading Apples",
    pid: process.pid,
  };
  fs.writeFileSync(file, JSON.stringify(job));
  fs.writeFileSync(
    path.join(directory, "enrichment.active.json"),
    JSON.stringify({ id }),
  );
  const denied = await cancel(
    request("POST", "https://evil.example", JSON.stringify({ job_id: id })),
  );
  assert.equal(denied.status, 403);
  assert.equal(
    fs.existsSync(path.join(directory, "jobs", `${id}.cancel`)),
    false,
  );
  assert.equal(
    (
      await cancel(
        request("POST", undefined, JSON.stringify({ pid: process.pid })),
      )
    ).status,
    400,
  );
  const allowed = await cancel(
    request("POST", undefined, JSON.stringify({ job_id: id })),
  );
  assert.equal(allowed.status, 202);
  assert.equal((await allowed.json()).cancel_requested, true);
  assert.equal(
    (await cancel(request("POST", undefined, JSON.stringify({ job_id: id }))))
      .status,
    202,
  );
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).status, "running");
  fs.writeFileSync(
    path.join(directory, "enrichment.active.json"),
    JSON.stringify({ id: "different" }),
  );
  assert.equal(
    (await cancel(request("POST", undefined, JSON.stringify({ job_id: id }))))
      .status,
    409,
  );
  fs.writeFileSync(file, JSON.stringify({ ...job, status: "cancelled" }));
  assert.equal(
    (await cancel(request("POST", undefined, JSON.stringify({ job_id: id }))))
      .status,
    202,
  );
  assert.equal(getJob(id)!.cancel_requested, false);
});

test("compact export excludes repeated counters, hashes and OCR; evidence remains available", () => {
  const root = path.join(directory, "enrichment", "a".repeat(64));
  const ocr = "Repeated OCR text ".repeat(2000);
  fs.writeFileSync(
    path.join(root, "items", `${"b".repeat(64)}.json`),
    JSON.stringify({
      item_id: 1,
      name: "Apples",
      merchant: "Store",
      fields: { category: "produce" },
      issues: [],
      status: "needs_review",
      ocr: { text: ocr, pages: [ocr] },
      key: "b".repeat(64),
      fingerprint: "c".repeat(64),
    }),
  );
  fs.writeFileSync(
    path.join(root, "events.jsonl"),
    JSON.stringify({
      at: "2026-11-17",
      stage: "ocr",
      message: "Reading Apples",
      total: 8000,
      completed: 1,
      snapshot: "c".repeat(64),
      item_id: 1,
    }) + "\n",
  );
  const compact = enrichmentDownload();
  const full = enrichmentDownload(true);
  assert.ok(compact.length < full.length / 10);
  assert.doesNotMatch(compact, /fingerprint|snapshot|Repeated OCR|"pages"/);
  assert.deepEqual(Object.keys(JSON.parse(compact).events[0]), [
    "at",
    "stage",
    "item_id",
    "message",
  ]);
  assert.match(JSON.parse(compact).warning, /inaccurate or wrong/);
  assert.match(full, /Repeated OCR/);
});

test("lifecycle actions reject arbitrary parameters and fresh starts while a job is active", async () => {
  const runtime = process.env.ENRICHMENT_RUNTIME_DIR!;
  for (const file of [
    "verified-runtime.json",
    "llama-b12359/llama-b12359/llama-server",
    "SmolVLM-500M-Instruct-Q8_0.gguf",
    "tessdata/eng.traineddata",
    "tessdata/fra.traineddata",
  ]) {
    fs.mkdirSync(path.dirname(path.join(runtime, file)), { recursive: true });
    fs.writeFileSync(path.join(runtime, file), "fixture");
  }
  fs.writeFileSync(
    path.join(directory, "jobs", `${id}.json`),
    JSON.stringify({
      id,
      dataset: "enrichment",
      status: "running",
      pid: process.pid,
    }),
  );
  fs.writeFileSync(
    path.join(directory, "enrichment.active.json"),
    JSON.stringify({ id }),
  );
  // Separate requests below use the same protection as all other refresh actions.
  for (const action of ["start", "restart"]) {
    const response = await POST(
      request("POST", undefined, JSON.stringify({ action })),
    );
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /Cancel the running analysis/);
  }
});

test("analysis failure reasons are actionable, allowlisted and never imply a missing GPU", () => {
  for (const [code, expected] of [
    ["tesseract_missing", /Tesseract was not found/],
    ["chromium_missing", /Chromium was not found/],
    ["runtime_missing", /CPU model\/runtime is missing/],
    ["extraction_runtime_failed", /runtime failed repeatedly/],
    ["runtime_start_failed", /could not start safely/],
    ["capture_runtime_failed", /capture worker could not continue/],
    ["analysis_storage_failed", /Free disk space/],
    ["analysis_resources_exhausted", /out of memory/],
    ["analysis_access_denied", /Check permissions/],
    ["resume_source_changed", /Start Analysis.*fresh run/],
    ["__proto__", /worker log for the cause/],
    ["toString", /worker log for the cause/],
  ] as const) {
    fs.writeFileSync(
      path.join(directory, "jobs", `${id}.json`),
      JSON.stringify({
        id,
        dataset: "enrichment",
        status: "failed",
        stage: "failed",
        message: "/secret/runtime.log",
        result: { code },
      }),
    );
    const job = getJob(id)!;
    assert.match(job.message!, expected);
    assert.doesNotMatch(JSON.stringify(job), /secret|on this Mac|GPU/);
  }
});

test("availability follows the runtime manifest for native and external server layouts", () => {
  const runtime = process.env.ENRICHMENT_RUNTIME_DIR!;
  const binary = path.join(runtime, "native", "bin", "llama-server.exe");
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(binary, "fixture");
  fs.writeFileSync(
    path.join(runtime, "verified-runtime.json"),
    JSON.stringify({ binary: "native/bin/llama-server.exe" }),
  );
  assert.equal(enrichmentStatus().enabled, true);
  const external = path.join(directory, "custom-server");
  fs.writeFileSync(external, "fixture");
  fs.writeFileSync(
    path.join(runtime, "verified-runtime.json"),
    JSON.stringify({ external_binary: external }),
  );
  assert.equal(enrichmentStatus().enabled, true);
});

test("Python launcher chooses Windows venv paths and preserves configured executable paths", () => {
  const original = process.env.PIPELINE_PYTHON;
  try {
    delete process.env.PIPELINE_PYTHON;
    assert.equal(pipelinePython("win32"), ".venv/Scripts/python.exe");
    assert.equal(pipelinePython("linux"), ".venv/bin/python");
    assert.equal(pipelinePython("darwin"), ".venv/bin/python");
    process.env.PIPELINE_PYTHON = "C:\\Program Files\\Python\\python.exe";
    assert.equal(pipelinePython("win32"), process.env.PIPELINE_PYTHON);
  } finally {
    if (original === undefined) delete process.env.PIPELINE_PYTHON;
    else process.env.PIPELINE_PYTHON = original;
  }
});
