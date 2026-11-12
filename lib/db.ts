import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import {
  refreshPriceSeeds,
  manualPrice,
  correctedBenchmark,
} from "./price-overrides";
import { refreshCategorySeeds, manualCategory } from "./category-overrides";

export class DbUnavailable extends Error {
  constructor(
    message: string,
    public hint: string,
  ) {
    super(message);
  }
}
export function dbPath(): string {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.FLYER_DB ||
      path.join(process.cwd(), "..", "flyers.db"),
  );
}
export function datasetPath(dataset: "statscan" | "benchmark"): string {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env[
      dataset === "statscan" ? "STATSCAN_DB" : "BENCHMARK_DB"
    ] || path.join(path.dirname(dbPath()), `${dataset}.db`),
  );
}
function identity(file: string): string {
  try {
    const s = fs.statSync(/*turbopackIgnore: true*/ file);
    return `${file}:${s.dev}:${s.ino}`;
  } catch {
    return `${file}:missing`;
  }
}
const g = globalThis as unknown as {
  __sourceDb?: {
    identity: string;
    db: Database.Database;
    attached: Set<string>;
  };
};

/** All sources are read-only. Reopen attachments together when any file is replaced. */
export function getDb(): Database.Database {
  refreshCategorySeeds();
  refreshPriceSeeds();
  const file = dbPath();
  const key = [file, datasetPath("statscan"), datasetPath("benchmark")]
    .map(identity)
    .join("|");
  if (g.__sourceDb?.identity === key) return g.__sourceDb.db;
  g.__sourceDb?.db.close();
  g.__sourceDb = undefined;
  if (!fs.existsSync(/*turbopackIgnore: true*/ file))
    throw new DbUnavailable(
      "Flyer data is unavailable.",
      "Run flyer_ingest.py or configure FLYER_DB.",
    );
  const db = new Database(/*turbopackIgnore: true*/ file, {
    readonly: true,
    fileMustExist: true,
  });
  db.pragma("busy_timeout = 5000");
  db.function("manual_category", manualCategory);
  db.function("manual_price", manualPrice);
  db.function("corrected_benchmark", correctedBenchmark);
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='items'",
      )
      .get()
  ) {
    db.close();
    throw new DbUnavailable(
      "The flyer database has no items table.",
      "Run flyer_ingest.py to initialize it.",
    );
  }
  const attached = new Set<string>();
  for (const name of ["statscan", "benchmark"] as const) {
    const target = datasetPath(name);
    if (!fs.existsSync(/*turbopackIgnore: true*/ target)) continue;
    try {
      // better-sqlite3 opens the main connection READONLY; SQLite attachments inherit that mode.
      db.prepare(`ATTACH DATABASE ? AS ${name}`).run(target);
      const table = name === "statscan" ? "ingest_runs" : "build_runs";
      if (
        !db
          .prepare(`SELECT 1 FROM ${name}.sqlite_master WHERE name=?`)
          .get(table)
      ) {
        db.exec(`DETACH DATABASE ${name}`);
        continue;
      }
      if (name === "benchmark") {
        const columns = db
          .prepare("PRAGMA benchmark.table_info(comparisons)")
          .all() as { name: string }[];
        if (!columns.some((c) => c.name === "source_flyer_id")) {
          db.exec("DETACH DATABASE benchmark");
          continue;
        }
      }
      attached.add(name);
    } catch (error) {
      console.error(`Optional ${name} database unavailable`, error);
    }
  }
  db.pragma("query_only = ON");
  g.__sourceDb = { identity: key, db, attached };
  return db;
}
export function hasDataset(name: string): boolean {
  getDb();
  return g.__sourceDb!.attached.has(name);
}

export const FLYER_SIGNATURE_SQL = `SELECT (SELECT COALESCE(MAX(id),0) FROM fetch_runs)||':'||COUNT(*)||':'||COALESCE(MAX(updated_at),'')||':'||COALESCE(SUM(last_seen_run_id),0)||':'||COALESCE(SUM(id),0) AS signature FROM items`;
export function flyerSignature(): string {
  return (getDb().prepare(FLYER_SIGNATURE_SQL).get() as { signature: string })
    .signature;
}
export interface BuildInfo {
  removed_at?: string | null;
  generation_id: string;
  flyer_signature: string;
  statscan_generation: string;
  finished_at: string;
  rows_read: number;
  matched: number;
  comparable: number;
  coverage: number;
  reused: number;
}
export function currentBuild(): BuildInfo | null {
  if (!hasDataset("benchmark") || !hasDataset("statscan")) return null;
  const build = getDb()
    .prepare("SELECT * FROM benchmark.build_runs ORDER BY id DESC LIMIT 1")
    .get() as BuildInfo | undefined;
  return build && !build.removed_at ? build : null;
}
export function benchmarkReady(): boolean {
  const build = currentBuild();
  if (!build || build.flyer_signature !== flyerSignature()) return false;
  const source = getDb()
    .prepare(
      "SELECT generation_id FROM statscan.ingest_runs ORDER BY id DESC LIMIT 1",
    )
    .get() as { generation_id: string } | undefined;
  return source?.generation_id === build.statscan_generation;
}
