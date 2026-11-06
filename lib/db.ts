import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/** Thrown when the database can't be used; the API turns it into a readable message. */
export class DbUnavailable extends Error {
  hint: string;
  constructor(message: string, hint: string) {
    super(message);
    this.hint = hint;
  }
}

const g = globalThis as unknown as { __flyerDb?: Database.Database; __flyerDbPath?: string };

export function dbPath(): string {
  // The database lives outside the app on purpose; tell Turbopack not to trace the filesystem here.
  return path.resolve(/*turbopackIgnore: true*/ process.env.FLYER_DB || path.join(process.cwd(), "..", "flyers.db"));
}

/** One cached read-only connection. The ingest job writes in WAL mode, so reads never block it. */
export function getDb(): Database.Database {
  const file = dbPath();
  if (g.__flyerDb && g.__flyerDbPath === file) return g.__flyerDb;
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
    throw new DbUnavailable(
      `No database found at ${file}.`,
      "Run flyer_ingest.py first, or point FLYER_DB in .env.local at your flyers.db file.",
    );
  }
  const db = new Database(/*turbopackIgnore: true*/ file, { readonly: true, fileMustExist: true });
  db.pragma("busy_timeout = 5000");
  const hasItems = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='items'").get();
  if (!hasItems) {
    db.close();
    throw new DbUnavailable(
      `${file} exists but has no flyer tables.`,
      "Run flyer_ingest.py against this file to create them.",
    );
  }
  g.__flyerDb = db;
  g.__flyerDbPath = file;
  return db;
}
