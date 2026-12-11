import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dbPath, datasetPath } from "../db";
import {
  CHOICE_PREFIX,
  SHARED_ITEM_PROFILE,
  type UserChange,
  type UserRecord,
  type UserSnapshot,
} from "./contract";
export { SHARED_ITEM_PROFILE } from "./contract";
import { validateUserValue } from "./validation";
import {
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "../custom-references";
import type { PersonalChoice } from "../benchmark-display";

const USER_SCHEMA_SQL = `
      CREATE TABLE IF NOT EXISTS user_profiles (
        id TEXT PRIMARY KEY,
        migrated INTEGER NOT NULL DEFAULT 0 CHECK(migrated IN (0,1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS user_records (
        profile_id TEXT NOT NULL REFERENCES user_profiles(id),
        key TEXT NOT NULL,
        value TEXT,
        version INTEGER NOT NULL CHECK(version > 0),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(profile_id, key)
      );
`;
const REFERENCE_REPLACEMENT_SQL = `
  CREATE TABLE IF NOT EXISTS reference_replacements (
    profile_id TEXT NOT NULL REFERENCES user_profiles(id),
    item_id INTEGER NOT NULL,
    job_id TEXT NOT NULL,
    offer_identity TEXT NOT NULL,
    choice_key TEXT NOT NULL,
    choice_version INTEGER NOT NULL,
    area_version INTEGER NOT NULL,
    province TEXT NOT NULL,
    postal TEXT NOT NULL,
    before_label TEXT NOT NULL,
    outcome TEXT,
    PRIMARY KEY(profile_id, item_id)
  );
`;
const REFERENCE_HISTORY_SQL = `
  CREATE TABLE IF NOT EXISTS analysis_reference_history (
    profile_id TEXT NOT NULL REFERENCES user_profiles(id),
    offer_identity TEXT NOT NULL,
    id TEXT NOT NULL,
    at TEXT NOT NULL,
    changes TEXT NOT NULL,
    PRIMARY KEY(profile_id, offer_identity, id)
  );
`;

/** Older personal databases had the v1 schema without an application marker. */
function isUnmarkedPersonalDb(db: Database.Database): boolean {
  const reference = new Database(":memory:");
  try {
    reference.exec(USER_SCHEMA_SQL);
    const schema = (connection: Database.Database) =>
      connection
        .prepare(
          "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
        )
        .all()
        .map((row) => {
          const entry = row as {
            type: string;
            name: string;
            tbl_name: string;
            sql: string;
          };
          return { ...entry, sql: entry.sql.replace(/\s+/g, " ").trim() };
        });
    const actual = JSON.stringify(schema(db));
    if (actual === JSON.stringify(schema(reference))) return true;
    reference.exec(REFERENCE_REPLACEMENT_SQL);
    if (actual === JSON.stringify(schema(reference))) return true;
    reference.exec(REFERENCE_HISTORY_SQL);
    if (actual === JSON.stringify(schema(reference))) return true;
    reference.exec(
      "ALTER TABLE reference_replacements ADD COLUMN clarification TEXT",
    );
    return actual === JSON.stringify(schema(reference));
  } finally {
    reference.close();
  }
}

export const PROFILE_COOKIE = "flyer_profile";
// Listing comparisons are canonical. Browser preferences and lists keep their profile.
export class UserDataError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function userDbPath(): string {
  return path.resolve(
    process.env.USER_DB || path.join(process.cwd(), "data", "user.db"),
  );
}
function physicalPath(file: string): string {
  if (fs.existsSync(file)) return fs.realpathSync(file);
  let parent = path.dirname(file);
  const tail = [path.basename(file)];
  while (!fs.existsSync(parent)) {
    tail.unshift(path.basename(parent));
    parent = path.dirname(parent);
  }
  return path.join(fs.realpathSync(parent), ...tail);
}
function sameFile(a: string, b: string): boolean {
  if (physicalPath(a) === physicalPath(b)) return true;
  if (!fs.existsSync(a) || !fs.existsSync(b)) return false;
  const first = fs.statSync(a),
    second = fs.statSync(b);
  return first.dev === second.dev && first.ino === second.ino;
}
/** The personal API's writable DB is never attached to a source connection. */
export function openUserDb(): Database.Database {
  const file = userDbPath();
  for (const source of [
    dbPath(),
    datasetPath("statscan"),
    datasetPath("benchmark"),
  ]) {
    for (const suffix of ["", ".previous", "-wal", "-shm"])
      if (sameFile(file, source + suffix))
        throw new Error(
          "USER_DB must be separate from source databases and their backups/sidecars.",
        );
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.closeSync(fs.openSync(file, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const db = new Database(file);
  try {
    db.pragma("busy_timeout = 5000");
    db.transaction(() => {
      const application = db.pragma("application_id", { simple: true });
      const version = db.pragma("user_version", { simple: true });
      if (
        (application !== 0 && application !== 1179408722) ||
        (version !== 0 && version !== 1)
      )
        throw new Error("Unsupported personal database format.");
      if (
        application === 0 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
          )
          .get() &&
        !isUnmarkedPersonalDb(db)
      )
        throw new Error("USER_DB points to an existing unrelated database.");
      db.exec(USER_SCHEMA_SQL);
      db.exec(REFERENCE_REPLACEMENT_SQL);
      db.exec(REFERENCE_HISTORY_SQL);
      if (
        !(
          db.pragma("table_info(reference_replacements)") as { name: string }[]
        ).some((column) => column.name === "clarification")
      )
        db.exec(
          "ALTER TABLE reference_replacements ADD COLUMN clarification TEXT",
        );
      db.pragma("user_version = 1");
      db.pragma("application_id = 1179408722");
    }).immediate();
    db.pragma("foreign_keys = ON");
    db.pragma("journal_mode = WAL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
export function profileHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
export function newProfile(db: Database.Database): string {
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO user_profiles(id) VALUES (?)").run(
    profileHash(token),
  );
  return token;
}
export function knownProfile(
  db: Database.Database,
  token: string | undefined,
): string | null {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const id = profileHash(token);
  return db.prepare("SELECT 1 FROM user_profiles WHERE id=?").get(id)
    ? id
    : null;
}
export function readUserData(db: Database.Database, id: string): UserSnapshot {
  return db
    .transaction(() => {
      const records = db
        .prepare(
          "SELECT key,value,version FROM user_records WHERE profile_id=? ORDER BY key",
        )
        .all(id) as UserRecord[];
      const merged = new Map(records.map((row) => [row.key, row]));
      for (const row of db
        .prepare(
          "SELECT key,value,version FROM user_records WHERE profile_id=?",
        )
        .all(SHARED_ITEM_PROFILE) as UserRecord[]) {
        if (row.key.startsWith(CHOICE_PREFIX)) merged.set(row.key, row);
      }
      return {
        records: [...merged.values()].sort((a, b) =>
          a.key.localeCompare(b.key),
        ),
        migrated: !!(
          db
            .prepare("SELECT migrated FROM user_profiles WHERE id=?")
            .get(id) as {
            migrated: number;
          }
        ).migrated,
      };
    })
    .deferred();
}
function checkChanges(input: unknown): UserChange[] {
  if (!Array.isArray(input) || input.length > 1000)
    throw new UserDataError(400, "Invalid personal data changes.");
  const seen = new Set<string>();
  for (const change of input) {
    if (
      !change ||
      typeof change.key !== "string" ||
      seen.has(change.key) ||
      !Number.isSafeInteger(change.version) ||
      change.version < 0
    )
      throw new UserDataError(400, "Invalid personal data revision.");
    try {
      validateUserValue(change.key, change.value);
    } catch (error) {
      throw new UserDataError(
        400,
        error instanceof Error ? error.message : "Invalid personal data.",
      );
    }
    seen.add(change.key);
  }
  return input;
}
function checkQuota(db: Database.Database, id: string): void {
  const size = db
    .prepare(
      "SELECT COUNT(*) AS count, COALESCE(SUM(length(CAST(key AS BLOB))+length(CAST(COALESCE(value,'') AS BLOB))),0) AS bytes FROM user_records WHERE profile_id=?",
    )
    .get(id) as { count: number; bytes: number };
  if (size.count > 1000 || size.bytes > 10_000_000)
    throw new UserDataError(
      413,
      "Your saved data exceeds the profile limit. Export it for recovery and reduce the import or saved list size.",
    );
}

function syncCustomSelections(
  db: Database.Database,
  previous: string | null,
  next: string | null,
) {
  const before = new Map(
    parseCustomReferences(previous).map((ref) => [ref.id, ref]),
  );
  const after = new Map(
    parseCustomReferences(next).map((ref) => [ref.id, ref]),
  );
  const stable = (value: object) =>
    JSON.stringify(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
    );
  const rows = db
    .prepare(
      "SELECT key,value FROM user_records WHERE profile_id=? AND value IS NOT NULL",
    )
    .all(SHARED_ITEM_PROFILE) as { key: string; value: string }[];
  for (const row of rows) {
    if (!row.key.startsWith(CHOICE_PREFIX)) continue;
    const choice: PersonalChoice = JSON.parse(row.value);
    const original = before.get(choice.productId);
    if (
      !original ||
      !choice.customReference ||
      stable(original) !== stable(choice.customReference)
    )
      continue;
    const reference = after.get(choice.productId);
    if (reference && stable(reference) === stable(original)) continue;
    const updated = reference
      ? {
          ...choice,
          customReference: reference,
          benchmark: null,
          generation: "",
        }
      : {
          ...choice,
          referenceMode: "manual",
          source: "none",
          productId: "",
          customReference: undefined,
          benchmark: null,
          generation: "",
        };
    const value = JSON.stringify(updated);
    validateUserValue(row.key, value);
    db.prepare(
      "UPDATE user_records SET value=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE profile_id=? AND key=?",
    ).run(value, SHARED_ITEM_PROFILE, row.key);
  }
}
export function writeUserData(
  db: Database.Database,
  id: string,
  input: unknown,
  migrate = false,
  onChange?: (change: UserChange, previous: string | null) => void,
): UserSnapshot {
  const changes = checkChanges(input);
  return db
    .transaction(() => {
      const before = readUserData(db, id);
      if (migrate && before.migrated) return before;
      const versions = new Map(before.records.map((r) => [r.key, r]));
      for (const change of changes) {
        if (migrate && versions.has(change.key)) continue;
        const existing = versions.get(change.key);
        // A request whose response was lost can safely be retried.
        if (existing?.value === change.value) continue;
        if ((existing?.version ?? 0) !== change.version)
          throw new UserDataError(
            409,
            "This data changed in another tab. Export unsaved changes or load the saved version before editing again.",
          );
        const target =
          !migrate && change.key.startsWith(CHOICE_PREFIX)
            ? SHARED_ITEM_PROFILE
            : id;
        if (target === SHARED_ITEM_PROFILE)
          db.prepare(
            "INSERT OR IGNORE INTO user_profiles(id,migrated) VALUES (?,1)",
          ).run(target);
        db.prepare(
          `INSERT INTO user_records(profile_id,key,value,version) VALUES (?,?,?,?)
        ON CONFLICT(profile_id,key) DO UPDATE SET value=excluded.value,version=user_records.version+1,updated_at=CURRENT_TIMESTAMP`,
        ).run(target, change.key, change.value, (existing?.version ?? 0) + 1);
        onChange?.(change, existing?.value ?? null);
        if (!migrate && change.key === CUSTOM_REFERENCES_KEY)
          syncCustomSelections(db, existing?.value ?? null, change.value);
      }
      checkQuota(db, id);
      checkQuota(db, SHARED_ITEM_PROFILE);
      if (migrate)
        db.prepare("UPDATE user_profiles SET migrated=1 WHERE id=?").run(id);
      return readUserData(db, id);
    })
    .immediate();
}
