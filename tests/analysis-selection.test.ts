import test from "node:test";
import assert from "node:assert/strict";
import { parseAnalysisSelection } from "../lib/analysis-selection";
import { POST } from "../app/api/enrichment/route";
import { analysisIneligibility } from "../lib/analysis-eligibility";

process.env.PIPELINE_LOCAL_BOUND = "1";
process.env.DATASET_REFRESH_ENABLED = "local";
const selection = {
  flyerIds: ["2", "1", "1"],
  categories: ["pantry", "produce", "produce"],
};
test("selection accepts known extra categories and canonicalizes repeated values", () => {
  assert.deepEqual(parseAnalysisSelection(selection), {
    flyerIds: ["1", "2"],
    categories: ["pantry", "produce"],
  });
  for (const value of [
    null,
    {},
    { ...selection, categories: [] },
    { ...selection, flyerIds: [] },
    { ...selection, url: "https://example.test" },
    { ...selection, categories: ["invented"] },
  ])
    assert.throws(() => parseAnalysisSelection(value));
});
test("weekly API rejects empty, injected and changed resume scope before enqueuing", async () => {
  for (const body of [
    { action: "start", selection: { flyerIds: [], categories: ["produce"] } },
    { action: "start", selection: { ...selection, categories: ["invented"] } },
    { action: "start", selection: { ...selection, path: "private" } },
    { action: "resume", selection },
  ]) {
    const response = await POST(
      new Request("http://localhost:3000/api/enrichment", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 400);
  }
});
test("browser eligibility accepts explicit categories and retains exact date checks", () => {
  const item = {
    category: "pantry",
    valid_from: "2026-11-20T11:00:00Z",
    valid_to: "2026-11-20T13:00:00Z",
    flyer_valid_from: "2026-11-20T11:00:00Z",
    flyer_valid_to: "2026-11-20T13:00:00Z",
  };
  const now = Date.parse("2026-11-20T12:00:00Z");
  assert.ok(analysisIneligibility(item, now));
  assert.equal(analysisIneligibility(item, now, ["pantry"]), null);
  assert.ok(
    analysisIneligibility({ ...item, flyer_valid_to: "2000-01-01" }, now, [
      "pantry",
    ]),
  );
});

test("Node enqueue carries a canonical selection through the real Python CLI into durable job state", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { enqueue } = await import("../lib/datasets/server");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "analysis-scope-bridge-"));
  const shim = path.join(root, "shim");
  fs.mkdirSync(shim);
  fs.writeFileSync(
    path.join(shim, "sitecustomize.py"),
    "import os, subprocess\nclass FixtureWorker:\n    def __init__(self, *args, **kwargs): self.pid = os.getpid()\nsubprocess.Popen = FixtureWorker\n",
  );
  const changes = {
    PIPELINE_STATE_DIR: path.join(root, "state"),
    PIPELINE_PYTHON: path.resolve(".venv/bin/python"),
    FLYER_DB: path.join(root, "flyers.db"),
    PYTHONPATH: [shim, process.cwd()].join(path.delimiter),
  };
  const old = Object.fromEntries(
    Object.keys(changes).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, changes);
  try {
    const result = await enqueue(
      "enrichment",
      false,
      undefined,
      "start",
      undefined,
      undefined,
      selection,
    );
    const record = JSON.parse(
      fs.readFileSync(
        path.join(root, "state", "jobs", `${result.id}.json`),
        "utf8",
      ),
    );
    assert.deepEqual(record.analysis_selection, {
      flyerIds: ["1", "2"],
      categories: ["pantry", "produce"],
    });
    assert.deepEqual(result.analysis_selection, record.analysis_selection);
    assert.equal(fs.existsSync(changes.FLYER_DB), false);
  } finally {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
