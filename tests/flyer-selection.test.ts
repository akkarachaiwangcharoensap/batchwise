import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FLYER_POSTAL_KEY,
  selectionKey,
  parseFlyerSelection,
  rememberFlyers,
  selectedFlyers,
  validFlyerIds,
  type FlyerCatalog,
} from "../lib/flyer-selection";
import { validateUserValue } from "../lib/user-data/validation";
import { POST as refresh } from "../app/api/datasets/[dataset]/refresh/route";
import { POST as catalog } from "../app/api/datasets/flyers/catalog/route";

const available: FlyerCatalog = {
  locations: ["K1A0B1"],
  flyers: [
    {
      id: "1",
      store: "market",
      merchant: "Market",
      name: "Weekly",
      validFrom: null,
      validTo: null,
    },
    {
      id: "2",
      store: "market",
      merchant: "Market",
      name: "Special",
      validFrom: null,
      validTo: null,
    },
    {
      id: "3",
      store: "other",
      merchant: "Other",
      name: "Weekly",
      validFrom: null,
      validTo: null,
    },
  ],
};

test("new areas start empty; exact flyer choices persist and new weekly flyers follow stores", () => {
  const empty = { stores: [], flyers: [] };
  assert.deepEqual(selectedFlyers(available, empty), []);
  const chosen = rememberFlyers(available, empty, ["1"]);
  const restored = parseFlyerSelection(JSON.stringify(chosen));
  assert.deepEqual(selectedFlyers(available, restored), ["1"]);
  const temporarilyMissing = {
    ...available,
    flyers: available.flyers.filter((f) => f.id !== "2"),
  };
  const retained = rememberFlyers(temporarilyMissing, restored, ["1"]);
  assert.deepEqual(selectedFlyers(available, retained), ["1"]);
  assert.deepEqual(restored.stores, ["market"]);
  const nextWeek = {
    ...available,
    flyers: available.flyers.map((f) => ({ ...f, id: f.id + "0" })),
  };
  assert.deepEqual(selectedFlyers(nextWeek, restored), ["10", "20"]);
  const none = rememberFlyers(available, restored, []);
  assert.deepEqual(selectedFlyers(nextWeek, none), []);
  assert.deepEqual(
    rememberFlyers({ ...available, flyers: [] }, chosen, []).stores,
    ["market"],
  );
  assert.equal(
    selectionKey(["K1A0B1", "K1N7K8"]),
    selectionKey(["K1N7K8", "K1A0B1", "K1N7K8"]),
  );
  assert.notEqual(selectionKey(["K1A0B1"]), selectionKey(["M5V2T6"]));
});

test("download postal preferences accept canonical areas without changing Browse filters", () => {
  validateUserValue(FLYER_POSTAL_KEY, "K1A0B1");
  validateUserValue(FLYER_POSTAL_KEY, "");
  validateUserValue(FLYER_POSTAL_KEY, null);
  for (const value of ["invalid", "K1A 0B1", "k1a0b1", "../private"])
    assert.throws(() => validateUserValue(FLYER_POSTAL_KEY, value));
});

test("personal-data validation accepts bounded selections including explicit deselect-all", () => {
  const key = selectionKey(available.locations);
  validateUserValue(
    key,
    JSON.stringify(rememberFlyers(available, { stores: [], flyers: [] }, [])),
  );
  for (const value of [
    "{}",
    '{"stores":[],"flyers":[{"id":"1","selected":"false"}]}',
    '{"stores":[],"flyers":[null]}',
  ])
    assert.throws(() => validateUserValue(key, value));
  assert.throws(() =>
    validateUserValue(selectionKey(["invalid"]), '{"stores":[],"flyers":[]}'),
  );
  for (const value of [
    [],
    [1],
    ["../1"],
    [""],
    null,
    "1",
    ["1".repeat(129)],
    Array(2001).fill("1"),
  ])
    assert.equal(validFlyerIds(value), false);
});

test("catalog authorization and refresh selection validation reject before starting workers", async () => {
  const previous = { ...process.env };
  try {
    process.env.DATASET_REFRESH_ENABLED = "token";
    process.env.DATASET_REFRESH_TOKEN = "fixture-token";
    const unauthorized = await catalog(
      new Request("http://localhost/api/datasets/flyers/catalog", {
        method: "POST",
      }),
    );
    assert.equal(unauthorized.status, 401);
    const headers = {
      authorization: "Bearer fixture-token",
      "content-type": "application/json",
    };
    assert.equal(
      (
        await catalog(
          new Request(
            "http://localhost/api/datasets/flyers/catalog?postal=invalid",
            { method: "POST", headers },
          ),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await catalog(
          new Request(
            "http://localhost/api/datasets/flyers/catalog?url=https://example.test",
            { method: "POST", headers },
          ),
        )
      ).status,
      400,
    );
    for (const [dataset, flyerIds] of [
      ["flyers", []],
      ["flyers", ["../1"]],
      ["statscan", ["1"]],
    ] as const) {
      const response = await refresh(
        new Request(`http://localhost/api/datasets/${dataset}/refresh`, {
          method: "POST",
          headers,
          body: JSON.stringify({ flyerIds }),
        }),
        { params: Promise.resolve({ dataset }) },
      );
      assert.equal(response.status, 400);
    }
    const crossOrigin = await catalog(
      new Request("http://localhost/api/datasets/flyers/catalog", {
        method: "POST",
        headers: { ...headers, origin: "https://example.test" },
      }),
    );
    assert.equal(crossOrigin.status, 403);
  } finally {
    for (const key of ["DATASET_REFRESH_ENABLED", "DATASET_REFRESH_TOKEN"])
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
  }
});

test("authorized catalog bridges to metadata-only Python using the requested postal area", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "flyer-catalog-test-"),
  );
  const previous = { ...process.env };
  const env = {
    PIPELINE_LOCAL_BOUND: "1",
    DATASET_REFRESH_ENABLED: "local",
    FLYER_REFRESH_ENABLED: "1",
    FLYER_LOCATIONS: "M5V2T6",
    PIPELINE_PYTHON: path.resolve(".venv/bin/python"),
    PYTHONPATH: directory,
    FLYER_DB: path.join(directory, "flyers.db"),
  };
  try {
    fs.writeFileSync(
      path.join(directory, "sitecustomize.py"),
      `
import requests
class Response:
    def raise_for_status(self): pass
    def json(self): return {'flyers': [{'id': 1, 'merchant': 'Fixture Market', 'name': 'Weekly', 'categories': ['Groceries']}]}
def get(self, url, **kwargs):
    assert url.endswith('/data'), 'Product requests forbidden'
    assert kwargs['params']['postal_code'] == 'K1A0B1'
    return Response()
requests.Session.get = get
`,
    );
    Object.assign(process.env, env);
    const response = await catalog(
      new Request(
        "http://localhost/api/datasets/flyers/catalog?postal=K1A0B1",
        { method: "POST" },
      ),
    );
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control")!, /private, no-store/);
    const body = await response.json();
    assert.deepEqual(body.locations, ["K1A0B1"]);
    assert.deepEqual(
      body.flyers.map((flyer: { id: string }) => flyer.id),
      ["1"],
    );
    assert.equal(fs.existsSync(env.FLYER_DB), false);
  } finally {
    for (const key of Object.keys(env))
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
