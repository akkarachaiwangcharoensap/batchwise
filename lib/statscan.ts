import type Database from "better-sqlite3";
import { getStatscanDb } from "./db";
import { usableObservation } from "./statscan-display";
import type {
  StatscanCatalog,
  StatscanProduct,
  StatscanGeography,
  StatscanSource,
  StatscanObservation,
  StatscanSeries,
} from "./statscan-types";

export class StatscanRequestError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function statscanMember(value: string): string {
  if (!/^[1-9]\d{0,11}$/.test(value))
    throw new StatscanRequestError("Invalid Statistics Canada identifier.");
  return value;
}
export function statscanPage(params: URLSearchParams) {
  const q = (params.get("q") ?? "").trim();
  if (q.length > 100)
    throw new StatscanRequestError("Search is limited to 100 characters.");
  function integer(
    key: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ) {
    const raw = params.get(key);
    if (raw === null) return fallback;
    if (
      !/^\d+$/.test(raw) ||
      !Number.isSafeInteger(Number(raw)) ||
      Number(raw) < minimum
    )
      throw new StatscanRequestError(`Invalid ${key}.`);
    return Math.min(Number(raw), maximum);
  }
  return {
    q,
    limit: integer("limit", 25, 1, 100),
    offset: integer("offset", 0, 0, 1_000_000_000),
  };
}
function sourceInfo(db: Database.Database): StatscanSource {
  const range = db
    .prepare(
      "SELECT MIN(ref_month) AS firstMonth,MAX(ref_month) AS latestMonth,COUNT(*) AS observations FROM prices",
    )
    .get() as Pick<
    StatscanSource,
    "firstMonth" | "latestMonth" | "observations"
  >;
  const run = db
    .prepare(
      "SELECT generation_id AS generation,release_date AS releaseDate,finished_at AS importedAt FROM ingest_runs ORDER BY id DESC LIMIT 1",
    )
    .get() as
    | Pick<StatscanSource, "generation" | "releaseDate" | "importedAt">
    | undefined;
  return {
    ...range,
    generation: run?.generation ?? "empty",
    releaseDate: run?.releaseDate ?? null,
    importedAt: run?.importedAt ?? null,
  };
}
const PRODUCT_COLUMNS =
  "product_id,display_name,original_label,canonical_unit,unit_quantity,source_unit,category,member_notes";
export function statscanCatalog(params: URLSearchParams): StatscanCatalog {
  const { q, limit, offset } = statscanPage(params);
  const db = getStatscanDb();
  return db.transaction(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const where = [
      "EXISTS(SELECT 1 FROM prices p WHERE p.product_id=products.product_id)",
      ...words.map(
        () => "LOWER(original_label || ' ' || display_name) LIKE ? ESCAPE '\\'",
      ),
    ].join(" AND ");
    const values = words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
    return {
      products: db
        .prepare(
          `SELECT ${PRODUCT_COLUMNS} FROM products WHERE ${where} ORDER BY display_name COLLATE NOCASE,unit_quantity,product_id LIMIT ? OFFSET ?`,
        )
        .all(...values, limit, offset) as StatscanProduct[],
      total: (
        db
          .prepare(`SELECT COUNT(*) AS n FROM products WHERE ${where}`)
          .get(...values) as { n: number }
      ).n,
      geographies: db
        .prepare(
          "SELECT geography_id,original_label,kind,province_code FROM geographies g WHERE EXISTS(SELECT 1 FROM prices p WHERE p.geography_id=g.geography_id) ORDER BY CASE kind WHEN 'country' THEN 0 WHEN 'province' THEN 1 ELSE 2 END,original_label",
        )
        .all() as StatscanGeography[],
      limit,
      offset,
      source: sourceInfo(db),
    };
  })();
}

export function statscanSeries(
  id: string,
  geographyId: string | null,
): StatscanSeries {
  statscanMember(id);
  if (geographyId !== null) statscanMember(geographyId);
  const db = getStatscanDb();
  return db.transaction(() => {
    const product = db
      .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products WHERE product_id=?`)
      .get(id) as StatscanProduct | undefined;
    if (!product)
      throw new StatscanRequestError(
        "Statistics Canada product not found.",
        404,
      );
    const geography = (
      geographyId === null
        ? db
            .prepare(
              "SELECT geography_id,original_label,kind,province_code FROM geographies WHERE kind='country' LIMIT 1",
            )
            .get()
        : db
            .prepare(
              "SELECT geography_id,original_label,kind,province_code FROM geographies WHERE geography_id=?",
            )
            .get(geographyId)
    ) as StatscanGeography | undefined;
    if (!geography)
      throw new StatscanRequestError(
        "Statistics Canada geography not found.",
        404,
      );
    const history = db
      .prepare(
        "SELECT ref_month AS month,value,canonical_price,status,symbol,terminated,comparable,reason,vector,coordinate FROM prices WHERE product_id=? AND geography_id=? ORDER BY ref_month",
      )
      .all(id, geography.geography_id) as StatscanObservation[];
    return {
      product,
      geography,
      history,
      latest: history.findLast(usableObservation) ?? null,
      source: sourceInfo(db),
    };
  })();
}
