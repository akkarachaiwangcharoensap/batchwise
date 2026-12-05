import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { GET, POST } from "../app/api/items/[id]/analysis/recovery/route";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "analysis-recovery-"));
const python = path.resolve(".venv/bin/python");
execFileSync(python, ["-m", "tests.setup_fixture", dir]);
Object.assign(process.env, {
  PIPELINE_STATE_DIR: path.join(dir, "state"),
  ENRICHMENT_RUNTIME_DIR: path.join(dir, "runtime"),
  PIPELINE_LOCAL_BOUND: "1",
  DATASET_REFRESH_ENABLED: "local",
  FLYER_DB: path.join(dir, "flyers.db"),
  STATSCAN_DB: path.join(dir, "statscan.db"),
  BENCHMARK_DB: path.join(dir, "benchmark.db"),
  FLYER_CATEGORY_OVERRIDES: path.join(dir, "categories.json"),
  FLYER_PRICE_OVERRIDES: path.join(dir, "prices.json"),
});
execFileSync(
  python,
  [
    "-c",
    `
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json
from grocery_pipeline.enrichment.capture import source_inventory
from grocery_pipeline.enrichment.weekly import weekly_inventory
config = Config.env()
item = source_inventory(config.flyer, [1])[0]
root = config.state / 'enrichment'
snapshot = 'a' * 64
atomic_json(root / 'latest.json', {'snapshot': snapshot})
atomic_json(root / snapshot / 'report.json', {'week': weekly_inventory(config.flyer)[0], 'status': 'partial', 'total': 1})
atomic_json(root / snapshot / 'items' / (item['key'] + '.json'), {**item, 'status': 'failed', 'phase': 'llm', 'reason': 'The extraction timed out.'})
`,
  ],
  { env: process.env },
);
const runtime = process.env.ENRICHMENT_RUNTIME_DIR!;
for (const file of [
  "server",
  "SmolVLM-500M-Instruct-Q8_0.gguf",
  "tessdata/eng.traineddata",
  "tessdata/fra.traineddata",
]) {
  const target = path.join(runtime, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, "fixture");
}
fs.writeFileSync(
  path.join(runtime, "verified-runtime.json"),
  JSON.stringify({ binary: "server" }),
);
// Exercise the real Python preparation/enqueue code without launching inference.
const launcher = path.join(dir, "python-fixture");
fs.writeFileSync(
  launcher,
  `#!${python}
import os, sys
from types import SimpleNamespace
sys.path.insert(0, os.getcwd())
from grocery_pipeline import jobs
jobs.subprocess.Popen = lambda *args, **kwargs: SimpleNamespace(pid=os.getppid())
if os.environ.get('RECOVERY_TEST_ENQUEUE_FAIL') == '1':
    def fail(*args, **kwargs):
        raise ValueError('Another analysis is running')
    jobs.enqueue = fail
from grocery_pipeline.enrichment.recovery import main
main()
`,
  { mode: 0o700 },
);
process.env.PIPELINE_PYTHON = launcher;
const url = "http://localhost:3000/api/items/1/analysis/recovery";
const context = { params: Promise.resolve({ id: "1" }) };
function post(body: unknown, origin = "http://localhost:3000") {
  return POST(
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin },
      body: JSON.stringify(body),
    }),
    context,
  );
}
let original: Record<string, unknown>;

test("recovery reads the originating weekly offer and rejects injected destinations and unauthorized writes", async () => {
  const response = await GET(new Request(url), context);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.recovery.scope, "weekly");
  assert.equal(body.recovery.phase, "llm");
  original = {
    key: body.recovery.key,
    scope: body.recovery.scope,
    snapshot: body.recovery.snapshot,
    revision: "",
    clarification: "One 500 g package.",
  };
  assert.equal((await post(original, "https://evil.example")).status, 403);
  assert.equal(
    (await post({ ...original, snapshot: "../../private" })).status,
    400,
  );
  assert.equal(
    (await post({ ...original, clarification: "x".repeat(2001) })).status,
    400,
  );
  assert.equal(
    (await post({ ...original, url: "https://example.com" })).status,
    400,
  );
  assert.equal(
    (
      await GET(
        new Request(url + "?scope=weekly&snapshot=../../private"),
        context,
      )
    ).status,
    400,
  );
  process.env.DATASET_REFRESH_ENABLED = "0";
  assert.equal((await post(original)).status, 503);
  process.env.DATASET_REFRESH_ENABLED = "local";
});

test("authorized recovery saves clarification and queues one originating record without exposing internals", async () => {
  const response = await post(original);
  assert.equal(response.status, 202);
  const body = await response.json();
  assert.equal(body.saved, true);
  assert.doesNotMatch(
    JSON.stringify(body),
    /"pid"|analysis_item_key|analysis_recovery|private|source_fingerprint/,
  );
  const job = JSON.parse(
    fs.readFileSync(
      path.join(dir, "state/jobs", body.job.id + ".json"),
      "utf8",
    ),
  );
  assert.equal(job.analysis_recovery.item_id, 1);
  assert.equal(job.analysis_recovery.scope, "weekly");
  assert.equal(job.analysis_recovery.snapshot, "a".repeat(64));
  assert.equal(job.analysis_item_id, undefined);
  const saved = (await (await GET(new Request(url), context)).json()).recovery;
  assert.equal(saved.clarification, original.clarification);
  assert.match(saved.revision, /^[a-f0-9]{64}$/);
  fs.unlinkSync(path.join(dir, "state/enrichment.active.json"));
  assert.equal(
    (await post({ ...original, clarification: "Stale edit" })).status,
    409,
  );
});

test("enqueue failure leaves the saved clarification and exposes its revision for a safe retry", async () => {
  const saved = (await (await GET(new Request(url), context)).json()).recovery;
  process.env.RECOVERY_TEST_ENQUEUE_FAIL = "1";
  const response = await post({
    ...original,
    revision: saved.revision,
    clarification: "Corrected size is 750 g.",
  });
  delete process.env.RECOVERY_TEST_ENQUEUE_FAIL;
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.saved, true);
  assert.match(body.error, /Clarification saved/);
  const current = (await (await GET(new Request(url), context)).json())
    .recovery;
  assert.equal(current.clarification, "Corrected size is 750 g.");
  assert.notEqual(current.revision, saved.revision);
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));
