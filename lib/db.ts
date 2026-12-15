import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { flyerDay } from "./flyer-history";
import { offerPayload, repeatedOfferPayload } from "./offer-duplicates";
import { identityCategory } from "./product-identity";
import {
  refreshSharedComparisons,
  sharedComparison,
  sharedComparisonIds,
} from "./shared-comparisons";
import {
  refreshPriceSeeds,
  manualPrice,
  correctedBenchmark,
} from "./price-overrides";
import { refreshCategorySeeds, manualCategory } from "./category-overrides";
import {
  productBenchmark,
  productPatch,
  productPatchIds,
  refreshProductDetails,
} from "./product-details";

export class DbUnavailable extends Error {
  constructor(
    message: string,
    public hint: string,
    public code?: "flyer_data_missing",
  ) {
    super(message);
  }
}
export function dbPath(): string {
  const legacy = path.join(process.cwd(), "..", "flyers.db");
  const local = path.join(process.cwd(), "flyers.db");
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.FLYER_DB ||
      (fs.existsSync(local) || !fs.existsSync(legacy) ? local : legacy),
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
  __statscanDb?: { identity: string; db: Database.Database };
  __sourceDb?: {
    identity: string;
    db: Database.Database;
    attached: Set<string>;
    callbacks?: unknown[];
  };
};

const callbacks = [
  flyerDay,
  offerPayload,
  repeatedOfferPayload,
  manualCategory,
  identityCategory,
  manualPrice,
  correctedBenchmark,
  productPatch,
  productPatchIds,
  productBenchmark,
  sharedComparison,
  sharedComparisonIds,
];
function bindFunctions(db: Database.Database) {
  db.function("flyer_day", { deterministic: true }, flyerDay);
  db.function("offer_payload", { deterministic: true }, offerPayload);
  db.function(
    "repeated_offer_payload",
    { deterministic: true },
    repeatedOfferPayload,
  );
  db.function("manual_category", manualCategory);
  db.function("identity_category", { deterministic: true }, identityCategory);
  db.function("manual_price", manualPrice);
  db.function("corrected_benchmark", correctedBenchmark);
  db.function("product_patch", productPatch);
  db.function("product_patch_ids", productPatchIds);
  db.function("product_benchmark", productBenchmark);
  db.function("shared_comparison", sharedComparison);
  db.function("shared_comparison_ids", sharedComparisonIds);
}

/** Source exploration does not require flyers or a matcher snapshot. */
export function getStatscanDb(): Database.Database {
  const file = datasetPath("statscan");
  const key = identity(file);
  if (g.__statscanDb?.identity === key) return g.__statscanDb.db;
  g.__statscanDb?.db.close();
  g.__statscanDb = undefined;
  let db: Database.Database | undefined;
  try {
    db = new Database(/*turbopackIgnore: true*/ file, {
      readonly: true,
      fileMustExist: true,
    });
    db.pragma("busy_timeout = 5000");
    db.pragma("query_only = ON");
    // Validate the contract without initializing or migrating a source database.
    db.prepare(
      "SELECT product_id,display_name,original_label,canonical_unit,unit_quantity,source_unit,category,member_notes FROM products LIMIT 0",
    ).all();
    db.prepare(
      "SELECT geography_id,original_label,kind,province_code FROM geographies LIMIT 0",
    ).all();
    db.prepare(
      "SELECT product_id,geography_id,ref_month,value,canonical_price,status,symbol,terminated,comparable,reason,vector,coordinate FROM prices LIMIT 0",
    ).all();
    db.prepare(
      "SELECT generation_id,release_date,finished_at FROM ingest_runs LIMIT 0",
    ).all();
    g.__statscanDb = { identity: key, db };
    return db;
  } catch {
    db?.close();
    throw new DbUnavailable(
      "Statistics Canada data is unavailable.",
      "Open Manage data to load or update the monthly averages.",
    );
  }
}

/** All sources are read-only. Reopen attachments together when any file is replaced. */
export function getDb(): Database.Database {
  refreshCategorySeeds();
  refreshPriceSeeds();
  refreshProductDetails();
  refreshSharedComparisons();
  const file = dbPath();
  const key =
    [file, datasetPath("statscan"), datasetPath("benchmark")]
      .map(identity)
      .join("|") + "|weekly-calendar-v2|offer-copies-v1|product-details-v5";
  if (g.__sourceDb?.identity === key) {
    if (
      !callbacks.every((fn, index) => fn === g.__sourceDb?.callbacks?.[index])
    ) {
      bindFunctions(g.__sourceDb.db);
      g.__sourceDb.callbacks = callbacks;
    }
    return g.__sourceDb.db;
  }
  g.__sourceDb?.db.close();
  g.__sourceDb = undefined;
  if (!fs.existsSync(/*turbopackIgnore: true*/ file))
    throw new DbUnavailable(
      "Flyer data is unavailable.",
      "Choose Fetch flyers to download offers for your area.",
      "flyer_data_missing",
    );
  const db = new Database(/*turbopackIgnore: true*/ file, {
    readonly: true,
    fileMustExist: true,
  });
  db.pragma("busy_timeout = 5000");
  bindFunctions(db);
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='items'",
      )
      .get()
  ) {
    const empty = !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get();
    db.close();
    throw new DbUnavailable(
      "The flyer database has no items table.",
      "Open Flyers & analysis to fetch offers. If this continues, ask the server administrator to check the data storage.",
      empty ? "flyer_data_missing" : undefined,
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
  g.__sourceDb = { identity: key, db, attached, callbacks };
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
