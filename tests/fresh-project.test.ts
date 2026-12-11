import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { GET as items } from "../app/api/items/route";
import { GET as status } from "../app/api/datasets/route";
import { POST as catalog } from "../app/api/datasets/flyers/catalog/route";
import { POST as refresh } from "../app/api/datasets/[dataset]/refresh/route";
import { capabilities, getJob } from "../lib/datasets/server";
import { DbUnavailable, dbPath, getDb } from "../lib/db";
import type { DatasetStatus } from "../lib/types";

test("fresh projects expose setup and protected downloads without creating source data on reads", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "batchwise-first-run-"));
  const previous = { ...process.env };
  const settings = {
    FLYER_DB: path.join(dir, "flyers.db"),
    STATSCAN_DB: path.join(dir, "statscan.db"),
    BENCHMARK_DB: path.join(dir, "benchmark.db"),
    USER_DB: path.join(dir, "user.db"),
    PIPELINE_STATE_DIR: path.join(dir, "state"),
    PIPELINE_RAW_DIR: path.join(dir, "raw"),
    PIPELINE_PYTHON: path.resolve(".venv/bin/python"),
    PIPELINE_LOCAL_BOUND: "1",
    DATASET_REFRESH_ENABLED: "local",
    PYTHONPATH: dir,
  };
  try {
    Object.assign(process.env, settings);
    delete process.env.FLYER_REFRESH_ENABLED;
    delete process.env.FLYER_LOCATIONS;
    assert.equal(dbPath(), settings.FLYER_DB);
    const response = await items(new NextRequest("http://localhost/api/items"));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "flyer_data_missing");
    const empty = await status();
    assert.equal(empty.status, 200);
    const body: DatasetStatus = await empty.json();
    assert.equal(body.refresh.enabled, true);
    assert.equal(body.refresh.flyersPostal, true);
    assert.equal(body.refresh.flyers, false);
    assert.equal(body.flyers, null);
    assert.equal(body.overview?.flyerItems, 0);
    assert.deepEqual(body.jobs, []);
    assert.equal(fs.existsSync(settings.FLYER_DB), false);
    process.env.PIPELINE_STATE_DIR = path.join(dir, "new", "nested", "state");
    assert.equal(capabilities().enabled, true);
    assert.equal((await status()).status, 200);
    assert.equal(fs.existsSync(path.join(dir, "new")), false);
    process.env.PIPELINE_STATE_DIR = settings.PIPELINE_STATE_DIR;
    fs.writeFileSync(settings.FLYER_DB, "");
    const uninitialized = await items(
      new NextRequest("http://localhost/api/items"),
    );
    assert.equal((await uninitialized.json()).code, "flyer_data_missing");
    assert.equal((await status()).status, 200);
    assert.equal(fs.statSync(settings.FLYER_DB).size, 0);
    fs.unlinkSync(settings.FLYER_DB);

    // Exercise the real Python catalog and enqueue bridge, with upstream requests
    // and background execution replaced at the worker boundary. No live network.
    fs.writeFileSync(
      path.join(dir, "sitecustomize.py"),
      `
import os, requests
assert os.environ['FLYER_REFRESH_ENABLED'] == '1'
assert os.environ['FLYER_LOCATIONS'] == 'K1A0B1'
class Response:
    def raise_for_status(self): pass
    def json(self): return {'flyers': [{'id': 1, 'merchant': 'Fixture Market', 'name': 'Weekly', 'categories': ['Groceries']}]}
def get(self, url, **kwargs):
    assert url.endswith('/data'), 'Product downloads forbidden in this fixture'
    return Response()
requests.Session.get = get
import grocery_pipeline.jobs
def enqueue(config, dataset, force=False, *args, **kwargs):
    assert dataset == 'flyers'
    assert kwargs['flyer_ids'] == ['1']
    assert str(config.flyer) == os.environ['FLYER_DB']
    return {'id': '11111111-1111-4111-8111-111111111111', 'dataset': dataset, 'status': 'queued', 'stage': 'queued', 'message': 'Fixture queued', 'started_at': '2026-11-26T12:00:00Z'}
grocery_pipeline.jobs.enqueue = enqueue
`,
    );
    const discovered = await catalog(
      new Request(
        "http://localhost/api/datasets/flyers/catalog?postal=K1A0B1",
        { method: "POST" },
      ),
    );
    assert.equal(discovered.status, 200);
    assert.equal((await discovered.json()).flyers[0].id, "1");
    const submitted = await refresh(
      new Request("http://localhost/api/datasets/flyers/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postal: "K1A0B1", flyerIds: ["1"] }),
      }),
      { params: Promise.resolve({ dataset: "flyers" }) },
    );
    assert.equal(submitted.status, 202);
    assert.equal((await submitted.json()).status, "queued");
    assert.equal(fs.existsSync(settings.FLYER_DB), false);
    const jobId = "11111111-1111-4111-8111-111111111111";
    fs.mkdirSync(path.join(settings.PIPELINE_STATE_DIR, "jobs"), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(settings.PIPELINE_STATE_DIR, "flyers.active.json"),
      JSON.stringify({ id: jobId }),
    );
    fs.writeFileSync(
      path.join(settings.PIPELINE_STATE_DIR, "jobs", `${jobId}.json`),
      JSON.stringify({
        id: jobId,
        dataset: "flyers",
        status: "running",
        stage: "downloading",
        message: "Fixture downloading",
        started_at: "2026-11-26T12:00:00Z",
      }),
    );
    assert.equal((await (await status()).json()).jobs[0].id, jobId);
    const record = path.join(
      settings.PIPELINE_STATE_DIR,
      "jobs",
      `${jobId}.json`,
    );
    fs.writeFileSync(
      record,
      JSON.stringify({
        id: jobId,
        dataset: "flyers",
        status: "done",
        stage: "done",
        message: "Flyers saved; averages unavailable",
        started_at: "2026-11-26T12:00:00Z",
        result: {
          flyer_status: "ok",
          statscan_status: "failed",
          statscan_error: "SECRET_REFERENCE_FAILURE",
        },
      }),
    );
    assert.deepEqual(getJob(jobId)?.flyer_result, {
      source_status: "ok",
      comparison_status: "not_run",
      statscan_status: "failed",
    });
    assert.ok(
      !JSON.stringify(getJob(jobId)).includes("SECRET_REFERENCE_FAILURE"),
    );
    fs.writeFileSync(
      record,
      JSON.stringify({
        id: jobId,
        dataset: "statscan",
        status: "failed",
        stage: "failed",
        message: "SECRET_MATCHING_FAILURE",
        started_at: "2026-11-26T12:00:00Z",
        result: {
          generation: "fixture",
          matching_error: "SECRET_MATCHING_FAILURE",
        },
      }),
    );
    assert.match(getJob(jobId)!.message, /data was loaded, but comparisons/);
    assert.ok(
      !JSON.stringify(getJob(jobId)).includes("SECRET_MATCHING_FAILURE"),
    );

    process.env.FLYER_REFRESH_ENABLED = "0";
    assert.equal(capabilities().flyersPostal, false);
    process.env.DATASET_REFRESH_ENABLED = "token";
    process.env.DATASET_REFRESH_TOKEN = "fixture-token";
    delete process.env.FLYER_REFRESH_ENABLED;
    assert.equal(capabilities().flyersPostal, false);
    assert.equal(
      (
        await refresh(
          new Request("http://localhost/api/datasets/flyers/refresh", {
            method: "POST",
          }),
          { params: Promise.resolve({ dataset: "flyers" }) },
        )
      ).status,
      401,
    );
    process.env.DATASET_REFRESH_ENABLED = "local";
    assert.equal(
      (
        await catalog(
          new Request(
            "http://localhost/api/datasets/flyers/catalog?postal=K1A0B1",
            { method: "POST", headers: { origin: "https://example.test" } },
          ),
        )
      ).status,
      403,
    );

    // The worker's newly published database is readable without restarting Node.
    execFileSync(
      settings.PIPELINE_PYTHON,
      [
        "-c",
        "from pathlib import Path; import sys; import tests.setup_fixture as fixture; fixture.rebuild = lambda config: None; fixture.build(Path(sys.argv[1]))",
        dir,
      ],
      {
        env: { ...process.env, PYTHONPATH: "" },
      },
    );
    assert.equal(
      (await items(new NextRequest("http://localhost/api/items"))).status,
      200,
    );
    const loaded: DatasetStatus = await (await status()).json();
    assert.ok(loaded.overview!.flyerItems! > 0);
    assert.notEqual(loaded.datasets.generation, body.datasets.generation);

    process.env.FLYER_DB = path.join(dir, "not-downloaded.db");
    const monthlyOnly: DatasetStatus = await (await status()).json();
    assert.ok(monthlyOnly.datasets.statscan?.generation_id);
    assert.ok(monthlyOnly.overview!.monthlyRecords! > 0);

    // Bad existing storage remains an actual error, never first-run guidance.
    process.env.FLYER_DB = path.join(dir, "invalid.db");
    fs.writeFileSync(process.env.FLYER_DB, "not a sqlite database");
    assert.throws(
      () => getDb(),
      (error) =>
        !(
          error instanceof DbUnavailable && error.code === "flyer_data_missing"
        ),
    );
  } finally {
    for (const key of [
      ...Object.keys(settings),
      "FLYER_REFRESH_ENABLED",
      "FLYER_LOCATIONS",
      "DATASET_REFRESH_TOKEN",
    ])
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("fresh default uses the checkout while existing legacy and configured paths are preserved", () => {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "batchwise-paths-")),
  );
  const cwd = process.cwd();
  const previous = process.env.FLYER_DB;
  const checkout = path.join(dir, "web");
  fs.mkdirSync(checkout);
  try {
    process.chdir(checkout);
    delete process.env.FLYER_DB;
    assert.equal(dbPath(), path.join(checkout, "flyers.db"));
    fs.writeFileSync(path.join(dir, "flyers.db"), "");
    assert.equal(dbPath(), path.join(dir, "flyers.db"));
    fs.writeFileSync(path.join(checkout, "flyers.db"), "");
    assert.equal(dbPath(), path.join(checkout, "flyers.db"));
    process.env.FLYER_DB = path.join(dir, "configured.db");
    assert.equal(dbPath(), process.env.FLYER_DB);
  } finally {
    process.chdir(cwd);
    if (previous === undefined) delete process.env.FLYER_DB;
    else process.env.FLYER_DB = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
