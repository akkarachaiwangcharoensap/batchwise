import { STATSCAN_LIST_KEY } from "../lib/statscan-selection";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { NextRequest } from "next/server";
import { GET, PATCH, POST } from "../app/api/user-data/route";
import {
  knownProfile,
  newProfile,
  openUserDb,
  profileHash,
  readUserData,
  UserDataError,
  writeUserData,
} from "../lib/user-data/server";
import { EMPTY_PLAN } from "../lib/planner";
import { PLAN_KEY, FILTERS_KEY, PROVINCE_KEY } from "../lib/user-data/contract";
import { selectionKey } from "../lib/flyer-selection";

const directory = fs.mkdtempSync(
  path.join(os.tmpdir(), "flyer-personal-test-"),
);
process.env.USER_DB = path.join(directory, "user.db");
process.env.FLYER_DB = path.join(directory, "flyers.db");
process.env.STATSCAN_DB = path.join(directory, "statscan.db");
process.env.BENCHMARK_DB = path.join(directory, "benchmark.db");
test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

function request(
  method: string,
  cookie?: string,
  changes?: unknown,
  headers?: Record<string, string>,
) {
  return new NextRequest("http://localhost/api/user-data", {
    method,
    headers: {
      host: "localhost",
      origin: "http://localhost",
      ...(cookie ? { cookie } : {}),
      ...(changes !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(changes !== undefined ? { body: JSON.stringify({ changes }) } : {}),
  });
}

test("profiles are isolated, durable across connections and contain only hashed credentials", () => {
  let db = openUserDb();
  const token = newProfile(db),
    id = profileHash(token),
    other = profileHash(newProfile(db));
  assert.equal(knownProfile(db, "a".repeat(64)), null);
  assert.equal(knownProfile(db, token), id);
  writeUserData(db, id, [
    { key: PLAN_KEY, value: JSON.stringify(EMPTY_PLAN), version: 0 },
  ]);
  assert.deepEqual(readUserData(db, other).records, []);
  const rows = db.prepare("SELECT id FROM user_profiles").all() as {
    id: string;
  }[];
  assert.ok(rows.every((r) => r.id !== token));
  db.close();
  db = openUserDb();
  assert.deepEqual(
    JSON.parse(readUserData(db, id).records[0].value!),
    EMPTY_PLAN,
  );
  assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
  assert.deepEqual(db.pragma("integrity_check"), [{ integrity_check: "ok" }]);
  db.close();
});

test("flyer selections persist privately across connections and personal-data snapshots", () => {
  let db = openUserDb();
  const profile = profileHash(newProfile(db));
  const other = profileHash(newProfile(db));
  const key = selectionKey(["K1A0B1"]);
  const value = JSON.stringify({
    stores: ["market"],
    flyers: [{ id: "1", selected: true }],
  });
  writeUserData(db, profile, [{ key, value, version: 0 }]);
  assert.deepEqual(readUserData(db, other).records, []);
  db.close();
  db = openUserDb();
  const snapshot = readUserData(db, profile);
  assert.equal(snapshot.records.find((row) => row.key === key)?.value, value);
  const restored = profileHash(newProfile(db));
  writeUserData(
    db,
    restored,
    snapshot.records.map((row) => ({ ...row, version: 0 })),
  );
  assert.equal(
    readUserData(db, restored).records.find((row) => row.key === key)?.value,
    value,
  );
  db.close();
});

test("Statistics Canada selections are private, survive snapshot restoration and reject invalid records", () => {
  const db = openUserDb();
  try {
    const profile = profileHash(newProfile(db));
    const other = profileHash(newProfile(db));
    const value = JSON.stringify(["21", "3"]);
    writeUserData(db, profile, [{ key: STATSCAN_LIST_KEY, value, version: 0 }]);
    assert.deepEqual(readUserData(db, other).records, []);
    const snapshot = readUserData(db, profile);
    assert.equal(
      snapshot.records.find((row) => row.key === STATSCAN_LIST_KEY)?.value,
      value,
    );
    writeUserData(
      db,
      other,
      snapshot.records.map((row) => ({ ...row, version: 0 })),
    );
    assert.equal(
      readUserData(db, other).records.find(
        (row) => row.key === STATSCAN_LIST_KEY,
      )?.value,
      value,
    );
    for (const invalid of [
      '["21","21"]',
      '["bad"]',
      "{}",
      JSON.stringify(Array.from({ length: 101 }, (_, i) => String(i + 1))),
    ])
      assert.throws(
        () =>
          writeUserData(db, profile, [
            { key: STATSCAN_LIST_KEY, value: invalid, version: 1 },
          ]),
        UserDataError,
      );
  } finally {
    db.close();
  }
});

test("migration is atomic, imports once and never replaces saved values or tombstones", () => {
  const db = openUserDb(),
    id = profileHash(newProfile(db));
  writeUserData(db, id, [
    { key: FILTERS_KEY, value: "category=meat", version: 0 },
    { key: PROVINCE_KEY, value: null, version: 0 },
  ]);
  const snapshot = writeUserData(
    db,
    id,
    [
      { key: FILTERS_KEY, value: "category=produce", version: 0 },
      { key: PROVINCE_KEY, value: "ON", version: 0 },
      { key: PLAN_KEY, value: JSON.stringify(EMPTY_PLAN), version: 0 },
    ],
    true,
  );
  assert.equal(snapshot.migrated, true);
  assert.equal(
    snapshot.records.find((r) => r.key === FILTERS_KEY)!.value,
    "category=meat",
  );
  assert.equal(
    snapshot.records.find((r) => r.key === PROVINCE_KEY)!.value,
    null,
  );
  assert.deepEqual(
    writeUserData(
      db,
      id,
      [{ key: FILTERS_KEY, value: "sort=unit", version: 0 }],
      true,
    ),
    snapshot,
  );
  const empty = profileHash(newProfile(db));
  assert.throws(
    () =>
      writeUserData(
        db,
        empty,
        [
          { key: FILTERS_KEY, value: "category=produce", version: 0 },
          { key: PLAN_KEY, value: '{"version":999}', version: 0 },
        ],
        true,
      ),
    UserDataError,
  );
  assert.deepEqual(readUserData(db, empty), { records: [], migrated: false });
  db.close();
});

test("stale revisions cannot overwrite data; retries are idempotent and multi-key conflicts roll back", () => {
  const db = openUserDb(),
    id = profileHash(newProfile(db));
  const change = [{ key: FILTERS_KEY, value: "category=produce", version: 0 }];
  const first = writeUserData(db, id, change);
  assert.deepEqual(writeUserData(db, id, change), first);
  assert.throws(
    () =>
      writeUserData(db, id, [
        { key: PROVINCE_KEY, value: "ON", version: 0 },
        { key: FILTERS_KEY, value: "sort=unit", version: 0 },
      ]),
    (error: unknown) => error instanceof UserDataError && error.status === 409,
  );
  assert.deepEqual(readUserData(db, id), first);
  writeUserData(db, id, [{ key: FILTERS_KEY, value: null, version: 1 }]);
  assert.throws(() => writeUserData(db, id, change), UserDataError);
  assert.equal(readUserData(db, id).records[0].version, 2);
  db.close();
});

test("validation rejects malformed data, duplicate keys, unknown keys and unsafe revisions", () => {
  const db = openUserDb(),
    id = profileHash(newProfile(db));
  for (const changes of [
    null,
    [{ key: "arbitrary", value: "x", version: 0 }],
    [{ key: FILTERS_KEY, value: {}, version: 0 }],
    [{ key: PROVINCE_KEY, value: "not-a-province", version: 0 }],
    [{ key: PLAN_KEY, value: '{"version":999}', version: 0 }],
    [{ key: FILTERS_KEY, value: "", version: -1 }],
    [
      { key: FILTERS_KEY, value: "", version: 0 },
      { key: FILTERS_KEY, value: "", version: 0 },
    ],
  ])
    assert.throws(() => writeUserData(db, id, changes), UserDataError);
  assert.deepEqual(readUserData(db, id).records, []);
  db.close();
});

test("personal API sets private cookies, rejects cross-origin access and requires a server-issued session for writes", async () => {
  const response = await GET(request("GET"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const cookie = response.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=strict/i);
  const credential = cookie.split(";")[0];
  const changes = [{ key: FILTERS_KEY, value: "category=produce", version: 0 }];
  assert.equal((await PATCH(request("PATCH", undefined, changes))).status, 401);
  assert.equal(
    (
      await PATCH(
        request("PATCH", credential, changes, { origin: "https://other.test" }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await GET(
        request("GET", credential, undefined, {
          "sec-fetch-site": "same-site",
        }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await PATCH(
        request("PATCH", credential, changes, { "content-type": "text/plain" }),
      )
    ).status,
    415,
  );
  assert.equal((await POST(request("POST", credential, changes))).status, 200);
  assert.equal((await GET(request("GET", credential))).status, 200);
  const second = await GET(request("GET"));
  assert.deepEqual((await second.json()).records, []);
  assert.equal(
    (
      await PATCH(
        request("PATCH", credential, [{ ...changes[0], value: "sort=unit" }]),
      )
    ).status,
    409,
  );
});

test("USER_DB cannot modify a source, symlink, hard link, backup or unrelated database", () => {
  const previous = process.env.USER_DB;
  const source = process.env.FLYER_DB!;
  const db = new Database(source);
  db.exec("CREATE TABLE items(id INTEGER PRIMARY KEY)");
  db.close();
  fs.symlinkSync(source, path.join(directory, "source-link.db"));
  fs.linkSync(source, path.join(directory, "source-hardlink.db"));
  for (const target of [
    source,
    source + ".previous",
    source + "-wal",
    path.join(directory, "source-link.db"),
    path.join(directory, "source-hardlink.db"),
  ]) {
    process.env.USER_DB = target;
    assert.throws(() => openUserDb(), /separate/);
  }
  const unrelated = path.join(directory, "other.db");
  const other = new Database(unrelated);
  other.exec("CREATE TABLE other(id INTEGER)");
  other.close();
  process.env.USER_DB = unrelated;
  assert.throws(() => openUserDb(), /unrelated/);
  process.env.USER_DB = previous;
  const verify = new Database(source, { readonly: true });
  assert.deepEqual(
    verify.prepare("SELECT name FROM sqlite_master WHERE type='table'").all(),
    [{ name: "items" }],
  );
  verify.close();
});

test("profile quota failures roll back and hot reads use the profile-key index", () => {
  const db = openUserDb(),
    id = profileHash(newProfile(db));
  const value = JSON.stringify({
    productId: "21",
    kind: "exact",
    quantity: "1",
    quantityUnit: "kg",
    generation: "test",
    benchmark: null,
  });
  writeUserData(
    db,
    id,
    Array.from({ length: 1000 }, (_, i) => ({
      key: `flyer:benchmark-choice:v1:${i}`,
      value,
      version: 0,
    })),
  );
  assert.throws(
    () =>
      writeUserData(db, id, [
        { key: "flyer:benchmark-choice:v1:overflow", value, version: 0 },
      ]),
    (error: unknown) => error instanceof UserDataError && error.status === 413,
  );
  assert.equal(readUserData(db, id).records.length, 1000);
  const details = db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT key,value,version FROM user_records WHERE profile_id=? ORDER BY key",
    )
    .all(id) as { detail: string }[];
  assert.ok(
    details.some((row) => /SEARCH.*INDEX.*profile_id/.test(row.detail)),
  );
  if (process.platform !== "win32")
    assert.equal(fs.statSync(process.env.USER_DB!).mode & 0o777, 0o600);
  db.close();
});

test("unmarked v1 personal databases are upgraded without losing profiles or records", () => {
  let db = openUserDb();
  const token = newProfile(db),
    id = profileHash(token);
  const before = writeUserData(
    db,
    id,
    [{ key: FILTERS_KEY, value: "category=produce", version: 0 }],
    true,
  );
  db.pragma("application_id = 0");
  db.close();
  db = openUserDb();
  assert.equal(db.pragma("application_id", { simple: true }), 1179408722);
  assert.equal(knownProfile(db, token), id);
  assert.deepEqual(readUserData(db, id), before);
  db.close();
  db = openUserDb();
  assert.deepEqual(readUserData(db, id), before);
  db.close();
});

test("unmarked lookalike tables without the personal schema constraints are rejected", () => {
  const original = process.env.USER_DB;
  const file = path.join(directory, "lookalike.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE user_profiles(id TEXT PRIMARY KEY, migrated INTEGER, created_at TEXT); CREATE TABLE user_records(profile_id TEXT,key TEXT,value TEXT,version INTEGER,updated_at TEXT); PRAGMA user_version=1",
  );
  db.close();
  process.env.USER_DB = file;
  try {
    assert.throws(() => openUserDb(), /unrelated/);
  } finally {
    process.env.USER_DB = original;
  }
});
