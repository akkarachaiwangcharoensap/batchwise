import { parseStatscanSelection } from "./statscan-selection";
import type Database from "better-sqlite3";
import { getStatscanDb } from "./db";
import { CATEGORIES } from "./categories";
import { isReferenceMonth } from "./reference-geography";
import { usableObservation } from "./statscan-display";
import { usableReferencePrice } from "./statscan-reference-price";
import type {
  StatscanCatalog,
  StatscanProduct,
  StatscanGeography,
  StatscanSource,
  StatscanObservation,
  StatscanSeries,
  StatscanReferenceList,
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
  const category = params.get("category") || "";
  if (category && !CATEGORIES.some(({ key }) => key === category))
    throw new StatscanRequestError("Invalid product category.");
  const db = getStatscanDb();
  return db.transaction(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const where = [
      "EXISTS(SELECT 1 FROM prices p WHERE p.product_id=products.product_id)",
      ...(category ? ["category = ?"] : []),
      ...words.map(
        () => "LOWER(original_label || ' ' || display_name) LIKE ? ESCAPE '\\'",
      ),
    ].join(" AND ");
    const values = words.map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
    if (category) values.unshift(category);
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
      categories: db
        .prepare(
          "SELECT DISTINCT category FROM products WHERE EXISTS(SELECT 1 FROM prices p WHERE p.product_id=products.product_id)",
        )
        .pluck()
        .all() as string[],
      referenceMonths: db
        .prepare(
          "SELECT DISTINCT ref_month FROM prices ORDER BY ref_month DESC",
        )
        .pluck()
        .all() as string[],
      ...(params.get("labels") === "1"
        ? {
            productLabels: Object.fromEntries(
              db
                .prepare("SELECT product_id, original_label FROM products")
                .raw()
                .all() as [string, string][],
            ),
          }
        : {}),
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

/** One source snapshot for all selections; no flyer or matcher dependency. */
export function statscanReferenceList(
  params: URLSearchParams,
): StatscanReferenceList {
  const raw = params.get("products");
  let ids: string[];
  try {
    ids = parseStatscanSelection(JSON.stringify(raw?.split(",") ?? []));
  } catch {
    throw new StatscanRequestError(
      "Select 1–100 distinct valid Statistics Canada products.",
    );
  }
  if (!ids.length)
    throw new StatscanRequestError("Select at least one product.");
  const geographyId = statscanMember(params.get("geography") ?? "");
  const month = params.get("month");
  if (month !== null && !isReferenceMonth(month))
    throw new StatscanRequestError("Invalid reference month. Use YYYY-MM.");
  const db = getStatscanDb();
  return db.transaction(() => {
    const geography = db
      .prepare(
        "SELECT geography_id,original_label,kind,province_code FROM geographies WHERE geography_id=?",
      )
      .get(geographyId) as StatscanGeography | undefined;
    if (!geography)
      throw new StatscanRequestError(
        "Statistics Canada geography not found.",
        404,
      );
    const placeholders = ids.map(() => "?").join(",");
    const products = db
      .prepare(
        `SELECT ${PRODUCT_COLUMNS} FROM products WHERE product_id IN (${placeholders})`,
      )
      .all(...ids) as StatscanProduct[];
    const entries = new Map(
      ids.map((id) => [
        id,
        {
          product_id: id,
          product: products.find((p) => p.product_id === id) ?? null,
          latest: null as StatscanObservation | null,
          newest: null as StatscanObservation | null,
        },
      ]),
    );
    // Stream source history once, newest first, and reuse the explorer's quality rules.
    // This avoids a second SQL definition of usable observations and N+1 queries.
    const rows = db
      .prepare(
        `SELECT product_id,ref_month AS month,value,canonical_price,status,symbol,terminated,comparable,reason,vector,coordinate FROM prices WHERE geography_id=? AND product_id IN (${placeholders})${month ? " AND ref_month=?" : ""} ORDER BY ref_month DESC`,
      )
      .iterate(geographyId, ...ids, ...(month ? [month] : []));
    for (const value of rows) {
      const row = value as StatscanObservation & { product_id: string };
      const entry = entries.get(row.product_id)!;
      if (!entry.newest) entry.newest = row;
      if (
        !entry.latest &&
        entry.product &&
        usableReferencePrice(entry.product, row)
      )
        entry.latest = row;
    }
    return {
      entries: [...entries.values()],
      ...(month ? { month } : {}),
      geography,
      source: sourceInfo(db),
    };
  })();
}
