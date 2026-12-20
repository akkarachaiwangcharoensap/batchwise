import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { appliedReferences, referencePreviews } from "./reference-preview";
import { browseComparison } from "./browse-comparison";
import { sharedChoice } from "./shared-comparisons";
import type { CustomReference } from "./custom-references";
import { withItemProvenance } from "./item-provenance";
import { PRICE_KEY_SQL, MANUAL_PRICE_SQL } from "./price-overrides";
import {
  withProductDetails,
  PRODUCT_NAME_SQL,
  PRODUCT_BRAND_SQL,
  PRODUCT_DESCRIPTION_SQL,
  PRODUCT_PRICE_SQL,
  PRODUCT_PRICE_BASIS_SQL,
  PRODUCT_DISPLAY_SQL,
  PRODUCT_UNIT_PRICE_SQL,
  PRODUCT_UNIT_SQL,
  PRODUCT_BASIS_SQL,
  PRODUCT_POST_SQL,
  PRODUCT_PATCH_SQL,
  PRODUCT_CHOICE_SQL,
  PRODUCT_CATEGORY_SQL,
  PRODUCT_CATEGORY_BASIS_SQL,
  PRODUCT_IDENTITY_SQL,
} from "./product-details";
import {
  comparisonSql,
  decodeBenchmark,
  datasetMeta,
  COMPARISON_STATUSES,
  province,
} from "./benchmark";
import { CATEGORY_KEY_SQL, MANUAL_CATEGORY_SQL } from "./category-overrides";
import {
  archiveMonth,
  archiveWeek,
  summarizeWeeks,
  weekEnd,
  currentFlyerWeek,
  type ArchiveWindow,
} from "./flyer-history";
import { referenceArea } from "./reference-geography";
import { getDb } from "./db";
import {
  VISIBLE_OFFERS_CTES,
  WATCHLIST_REPEAT_KEY_SQL,
} from "./offer-duplicates";
import {
  NON_FOOD,
  categoryOrder,
  SORT_OPTIONS,
  STORAGE_OPTIONS,
  UNIT_OPTIONS,
} from "./categories";
import { coreTokens, jaccard, compatibleQualifiers } from "./similar";
import browseExclusions from "../data/curated/browse-exclusions.json";
import { productSearch } from "./product-search";
import type { Facet, FlyerItem, ItemDetail, ItemsResponse } from "./types";

export interface Filters {
  average?: "any" | "below" | "above";
  notExpired: boolean;
  period: "current" | "past";
  weekly: boolean;
  month: string;
  week: string;
  benchmarkOnly: boolean;
  comparisons: string[];
  benchmarkHigh: boolean;
  categories: string[];
  storage: string[];
  merchants: string[];
  q: string;
  products?: string[];
  productFocus?: string | null;
  foodOnly: boolean;
  confidentOnly: boolean; // hide categories we are unsure about
  statedStorageOnly: boolean; // hide freshness we only assumed
  postal: string;
  province: string;
  sort: string;
  unit: string;
  limit: number;
  offset: number;
}

const csv = (v: string | null) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30);

export function parseFilters(sp: URLSearchParams): Filters {
  const sortKeys = SORT_OPTIONS.map((s) => s.key);
  const storageKeys = STORAGE_OPTIONS.map((s) => s.key);
  const unitKeys = UNIT_OPTIONS.map((s) => s.key);
  const period = sp.get("period") === "past" ? "past" : "current";
  const week = period === "past" ? archiveWeek(sp.get("week")) : "";
  const sort = sp.get("sort") ?? (period === "past" ? "recent" : "name");
  const unit = sp.get("unit") ?? "per_100g";
  const postal = (sp.get("postal") ?? "").replace(/\s/g, "").toUpperCase();
  const search = productSearch(sp);
  return {
    average:
      sp.get("average") === "below"
        ? "below"
        : sp.get("average") === "above"
          ? "above"
          : "any",
    notExpired: sp.get("not_expired") === "1",
    period,
    weekly: sp.get("group") === "week",
    month: period === "past" && !week ? archiveMonth(sp.get("month")) : "",
    week,
    province: referenceArea(sp.get("province") ?? ""),
    benchmarkOnly: sp.get("benchmark") === "1",
    comparisons: csv(sp.get("comparison")).filter((v) =>
      (COMPARISON_STATUSES as readonly string[]).includes(v),
    ),
    benchmarkHigh: sp.get("benchmark_confidence") !== "all",
    categories: csv(sp.get("category")).filter((c) => /^[a-z_]+$/.test(c)),
    storage: csv(sp.get("storage")).filter((s) => storageKeys.includes(s)),
    merchants: csv(sp.get("merchant")),
    q: (sp.get("q") ?? "").trim().slice(0, 100),
    ...(search.active
      ? { products: search.terms, productFocus: search.focus }
      : {}),
    foodOnly: sp.get("food") !== "0",
    confidentOnly: sp.get("confident") === "1",
    statedStorageOnly: sp.get("strict") === "1",
    postal: /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal) ? postal : "",
    sort: sortKeys.includes(sort) ? sort : "name",
    unit: unitKeys.includes(unit) ? unit : "per_100g",
    limit: Math.min(
      Math.max(parseInt(sp.get("limit") ?? "60", 10) || 60, 1),
      200,
    ),
    offset: Math.min(
      1_000_000_000,
      Math.max(parseInt(sp.get("offset") ?? "0", 10) || 0, 0),
    ),
  };
}

// "Current" = the flyer (or the item) is valid right now. Timestamps are stored in UTC.
// These queries read the base tables directly so they don't depend on the ingest views.
const COLS = `i.id AS item_id, m.name AS merchant, f.id AS flyer_id, f.name AS flyer_name, f.flyer_url,
  ${PRODUCT_NAME_SQL} AS name, ${PRODUCT_BRAND_SQL} AS brand, ${PRODUCT_DESCRIPTION_SQL} AS description, ${PRODUCT_PRICE_SQL} AS price, i.price AS source_price, ${PRICE_KEY_SQL} AS price_key, ${PRODUCT_PRICE_BASIS_SQL} AS price_basis, i.original_price, i.pre_price_text, ${PRODUCT_POST_SQL} AS post_price_text,
  i.sale_story, ${PRODUCT_DISPLAY_SQL} AS price_display, i.price_display AS source_price_display, i.source_category,
  ${MANUAL_PRICE_SQL} AS price_override, ${MANUAL_CATEGORY_SQL} AS category_override,
  ${PRODUCT_CATEGORY_SQL} AS category,
  ${PRODUCT_CATEGORY_BASIS_SQL} AS category_basis,
  CASE WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'electronic product identity' ELSE i.category_rule END AS category_rule,
  CASE WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'high' ELSE i.category_confidence END AS category_confidence,
  CASE WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'The product name identifies an electronic device or accessory.' ELSE i.category_note END AS category_note, i.content_hash AS extraction_source_hash,
  COALESCE(${PRODUCT_IDENTITY_SQL},i.category) AS suggested_category, ${CATEGORY_KEY_SQL} AS category_key,
  CASE WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'unknown' ELSE i.storage END AS storage,
  CASE WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'none' ELSE i.storage_basis END AS storage_basis,
  ${PRODUCT_UNIT_PRICE_SQL} AS calc_unit_price, ${PRODUCT_UNIT_SQL} AS calc_unit,
  ${PRODUCT_BASIS_SQL} AS calc_basis, i.image_url, i.cutout_image_url, i.item_url, i.link_source,
  ${PRODUCT_PATCH_SQL} AS product_patch, ${PRODUCT_CHOICE_SQL} AS product_choice_inputs,
  f.valid_from AS flyer_valid_from, f.valid_to AS flyer_valid_to,
  COALESCE(i.valid_from, f.valid_from) AS valid_from, COALESCE(i.valid_to, f.valid_to) AS valid_to,
  CASE WHEN COALESCE(i.valid_to,f.valid_to) < datetime('now') THEN 'ended'
    WHEN COALESCE(i.valid_from,f.valid_from) > datetime('now') THEN 'upcoming'
    WHEN COALESCE(i.valid_from,f.valid_from) IS NULL AND COALESCE(i.valid_to,f.valid_to) IS NULL THEN 'unknown'
    ELSE 'active' END AS offer_status`;
const FROM = `FROM items i JOIN flyers f ON f.id = i.flyer_id JOIN merchants m ON m.id = f.merchant_id`;
export function productEditIdentity(id: number) {
  return getDb()
    .prepare(
      `SELECT ${CATEGORY_KEY_SQL} AS key, ${PRICE_KEY_SQL} AS price_key, i.content_hash AS source_hash ${FROM} WHERE i.id=?`,
    )
    .get(id) as
    { key: string; price_key: string; source_hash: string | null } | undefined;
}
const IS_CURRENT = `(COALESCE(i.valid_from, f.valid_from) IS NULL OR COALESCE(i.valid_from, f.valid_from) <= datetime('now'))
  AND (COALESCE(i.valid_to, f.valid_to) IS NULL OR COALESCE(i.valid_to, f.valid_to) >= datetime('now'))`;
function currentCte(
  postal = "",
  referenceProvince = "",
  period: "current" | "past" = "current",
  weekly = false,
  cachedComparison?: ReturnType<typeof comparisonSql>,
): string {
  const b = cachedComparison ?? comparisonSql(postal, referenceProvince);
  // Curated, version-controlled patterns; quote SQL literals and evaluate once per materialized row.
  const excluded = browseExclusions
    .map((rule) => `lower(i.name) GLOB '${rule.pattern.replaceAll("'", "''")}'`)
    .join(" OR ");
  const from = "flyer_day(COALESCE(i.valid_from,f.valid_from))";
  const to = "flyer_day(COALESCE(i.valid_to,f.valid_to))";
  const start = currentFlyerWeek();
  const validity =
    period === "past"
      ? `COALESCE(i.valid_to, f.valid_to) < datetime('now')${weekly ? ` AND COALESCE(${from},${to}) < '${start}'` : ""}`
      : weekly
        ? `(${from} IS NULL OR ${from} <= '${weekEnd(start)}') AND (${to} IS NULL OR ${to} >= '${start}') AND (${from} IS NULL OR ${to} IS NULL OR ${from} <= ${to})`
        : IS_CURRENT;
  const archiveDates =
    period === "past" ? `, ${from} AS archive_from, ${to} AS archive_to` : "";
  return `WITH ${VISIBLE_OFFERS_CTES}, cur AS (SELECT ${COLS}${archiveDates}, CASE WHEN ${MANUAL_CATEGORY_SQL} IS NOT NULL THEN 0 WHEN ${excluded} THEN 1 ELSE 0 END AS browse_non_food, ${b.cols} ${FROM} ${b.join} WHERE i.id IN (SELECT id FROM visible_offers) AND (${validity}))`;
}

type Part =
  "categories" | "storage" | "merchants" | "comparison" | "history" | "search";

function searchPredicate(terms: string[]) {
  const params: string[] = [];
  const groups = terms.map((term) => {
    const words = term.split(/\s+/).map((word) => {
      const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
      params.push(like, like);
      return "(name LIKE ? ESCAPE '\\' OR brand LIKE ? ESCAPE '\\')";
    });
    return `(${words.join(" AND ")})`;
  });
  return { sql: groups.length ? `(${groups.join(" OR ")})` : "", params };
}

/** WHERE clause for the filters; `omit` leaves one facet's own filter out so its counts stay useful. */
function buildWhere(
  f: Filters,
  omit?: Part,
): { sql: string; params: (string | number)[] } {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (f.notExpired) clauses.push("valid_to >= datetime('now')");
  const inList = (col: string, vals: string[]) => {
    clauses.push(`${col} IN (${vals.map(() => "?").join(",")})`);
    params.push(...vals);
  };
  if (omit !== "history" && f.period === "past" && f.week) {
    if (f.weekly && f.week >= currentFlyerWeek()) clauses.push("0");
    clauses.push("COALESCE(archive_from, archive_to) <= ? AND archive_to >= ?");
    params.push(weekEnd(f.week), f.week);
  }
  if (omit !== "history" && f.period === "past" && f.month) {
    clauses.push("substr(valid_to, 1, 7) = ?");
    params.push(f.month);
  }
  if (omit !== "categories" && f.categories.length)
    inList("category", f.categories);
  if (omit !== "storage" && f.storage.length) inList("storage", f.storage);
  if (omit !== "merchants" && f.merchants.length)
    inList("merchant", f.merchants);
  if (omit !== "search") {
    const terms = f.products?.length
      ? f.productFocus && f.products.includes(f.productFocus)
        ? [f.productFocus]
        : f.products
      : f.q
        ? [f.q]
        : [];
    const search = searchPredicate(terms);
    if (search.sql) clauses.push(search.sql);
    params.push(...search.params);
  }
  if (f.foodOnly) {
    clauses.push(`category NOT IN (${NON_FOOD.map(() => "?").join(",")})`);
    params.push(...NON_FOOD);
    clauses.push("browse_non_food = 0");
  }
  if (f.confidentOnly)
    clauses.push(
      "(category_basis = 'manual' OR category_confidence IN ('high','medium'))",
    );
  if (f.statedStorageOnly)
    clauses.push("NOT (storage = 'fresh' AND storage_basis = 'assumed')");
  if (f.postal) {
    clauses.push(
      `flyer_id IN (SELECT fl.flyer_id FROM flyer_locations fl JOIN locations l ON l.id = fl.location_id WHERE l.postal_code = ?)`,
    );
    params.push(f.postal);
  }
  if (f.benchmarkOnly)
    clauses.push(
      "benchmark_json IS NOT NULL AND json_extract(benchmark_json,'$.product_id') IS NOT NULL",
    );
  if (omit !== "comparison" && f.comparisons.length)
    inList("benchmark_status", f.comparisons);
  if (
    (f.sort === "benchmark" ||
      f.comparisons.some((v) =>
        ["below_benchmark", "near_benchmark", "above_benchmark"].includes(v),
      )) &&
    f.benchmarkHigh &&
    (!f.average || f.average === "any")
  )
    clauses.push(
      "(benchmark_status IN ('no_benchmark','not_comparable') OR benchmark_safe = 1)",
    );
  if (f.sort === "benchmark" && (!f.average || f.average === "any"))
    clauses.push("benchmark_difference IS NOT NULL");
  if (f.sort === "unit") {
    clauses.push("calc_unit = ? AND calc_unit_price IS NOT NULL");
    params.push(f.unit);
  }
  return {
    sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
    params,
  };
}

const ORDER: Record<string, string> = {
  recent:
    "valid_from IS NULL, valid_from DESC, valid_to DESC, name COLLATE NOCASE ASC",
  benchmark: "benchmark_difference ASC, name COLLATE NOCASE ASC",
  name: "CASE WHEN trim(name) = '' THEN 2 WHEN price IS NULL THEN 1 ELSE 0 END, name COLLATE NOCASE ASC, merchant COLLATE NOCASE ASC",
  store: "merchant COLLATE NOCASE ASC, name COLLATE NOCASE ASC",
  price: "price IS NULL, price ASC, name COLLATE NOCASE ASC",
  unit: "calc_unit_price ASC, name COLLATE NOCASE ASC",
};

const toIso = (s: string | null) => (s ? `${s.replace(" ", "T")}Z` : null);

type AverageProjection = {
  payload: string | null;
  status: string;
  confidence: string;
  safe: number;
  percent: number | null;
  benchmark: FlyerItem["benchmark"];
  preview: FlyerItem["comparison_preview"];
};
const averageCache = new Map<
  string,
  { expires: number; rows: Map<number, AverageProjection> }
>();
let averageBuilds = 0;
export function averageComparisonCacheStats() {
  return { builds: averageBuilds, entries: averageCache.size };
}

function queryInTransaction(
  f: Filters,
  custom: CustomReference[] = [],
): ItemsResponse {
  const db = getDb();
  let CURRENT_CTE: string;
  let averageRows: Map<number, AverageProjection> | undefined;
  if (f.average && f.average !== "any") {
    const meta = datasetMeta();
    let analysisRevision = "";
    if (custom.length) {
      const directory = path.resolve(
        process.env.PIPELINE_STATE_DIR || "data/state",
        "enrichment/item-history",
      );
      try {
        const stat = fs.statSync(directory);
        analysisRevision = `${directory}:${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}`;
      } catch {
        analysisRevision = `${directory}:missing`;
      }
    }
    const cacheKey = JSON.stringify([
      meta.generation,
      f.postal,
      f.province,
      f.period,
      f.weekly,
      currentFlyerWeek(),
      analysisRevision,
      createHash("sha256").update(JSON.stringify(custom)).digest("hex"),
    ]);
    const hit = averageCache.get(cacheKey);
    if (hit && hit.expires > Date.now()) {
      averageRows = hit.rows;
      averageCache.delete(cacheKey);
      averageCache.set(cacheKey, hit);
    } else {
      const rows = new Map<number, AverageProjection>();
      const preview = referencePreviews(f.postal, f.province);
      const source = currentCte(f.postal, f.province, f.period, f.weekly);
      for (const raw of db
        .prepare(`${source} SELECT * FROM cur`)
        .iterate() as Iterable<
        FlyerItem & {
          benchmark_json: string | null;
          benchmark_status: string;
          benchmark_confidence: string;
          benchmark_safe: number;
        }
      >) {
        const decoded = decodeBenchmark({
          ...raw,
          valid_from: toIso(raw.valid_from),
          valid_to: toIso(raw.valid_to),
        });
        const item = preview(
          custom.length
            ? withItemProvenance(decoded)
            : withProductDetails(decoded, false),
        );
        const comparison = browseComparison(
          item,
          sharedChoice(item) ?? null,
          meta.statscan?.generation_id ?? "",
          f.province,
          custom,
        );
        const percent = comparison?.percent_difference;
        rows.set(item.item_id, {
          payload: raw.benchmark_json,
          status: raw.benchmark_status,
          confidence: raw.benchmark_confidence,
          safe: raw.benchmark_safe,
          percent: percent != null && Number.isFinite(percent) ? percent : null,
          benchmark: item.benchmark,
          preview: item.comparison_preview,
        });
      }
      // Expiry/start boundaries can change eligibility even without a file write.
      const boundary = db
        .prepare(
          `SELECT MIN(t) AS t FROM (
        SELECT unixepoch(COALESCE(i.valid_from,f.valid_from))*1000 AS t ${FROM}
        UNION ALL SELECT unixepoch(COALESCE(i.valid_to,f.valid_to))*1000+1000 AS t ${FROM}
      ) WHERE t > ?`,
        )
        .get(Date.now()) as { t: number | null };
      const expires = Math.min(
        boundary.t ?? Infinity,
        (Math.floor(Date.now() / 86400000) + 1) * 86400000,
      );
      averageCache.set(cacheKey, { rows, expires });
      while (averageCache.size > 3)
        averageCache.delete(averageCache.keys().next().value!);
      averageBuilds++;
      averageRows = rows;
    }
    const rows = averageRows;
    db.function(
      "average_payload",
      (id: number) => rows.get(id)?.payload ?? null,
    );
    db.function(
      "average_status",
      (id: number) => rows.get(id)?.status ?? "no_benchmark",
    );
    db.function(
      "average_confidence",
      (id: number) => rows.get(id)?.confidence ?? "none",
    );
    db.function("average_safe", (id: number) => rows.get(id)?.safe ?? 0);
    db.function(
      "average_difference",
      (id: number) => rows.get(id)?.percent ?? null,
    );
    const projection = {
      cols: "average_payload(i.id) AS benchmark_json, average_status(i.id) AS benchmark_status, average_confidence(i.id) AS benchmark_confidence, average_safe(i.id) AS benchmark_safe, average_difference(i.id) AS benchmark_difference",
      join: "",
    };
    CURRENT_CTE = currentCte(
      f.postal,
      f.province,
      f.period,
      f.weekly,
      projection,
    ).replace("cur AS (", "average_candidates AS (");
    CURRENT_CTE += `, cur AS (SELECT *, benchmark_difference AS average_difference FROM average_candidates WHERE benchmark_difference ${f.average === "below" ? "<" : ">"} 0)`;
  } else CURRENT_CTE = currentCte(f.postal, f.province, f.period, f.weekly);

  const main = buildWhere(f);
  const columns = db
    .prepare(`${CURRENT_CTE} SELECT * FROM cur LIMIT 0`)
    .columns()
    .map((c) => c.name)
    .filter(
      (name) =>
        ![
          "browse_non_food",
          "archive_from",
          "archive_to",
          "average_difference",
        ].includes(name),
    );
  const object = columns.map((name) => `'${name}', "${name}"`).join(",");
  const facets: [string, Part][] = [
    ["category", "categories"],
    ["merchant", "merchants"],
    ["storage", "storage"],
    ["benchmark_status", "comparison"],
  ];
  const facetQueries = facets.map(([col, omit]) => {
    const where = buildWhere(f, omit);
    return {
      sql: `(SELECT json_group_array(json_object('value',value,'count',count)) FROM (SELECT ${col} AS value,COUNT(*) AS count FROM cur ${where.sql} GROUP BY ${col})) AS ${omit}`,
      params: where.params,
    };
  });
  // Share the validated source join across counts and all four facets. Repeating that join
  // separately scans the large comparison snapshot once per facet and dominates list latency.
  const history = f.period === "past" ? buildWhere(f, "history") : null;
  const historySql = history
    ? `,
    (SELECT json_group_array(json_object('flyer',flyer_id,'store',merchant,'from',archive_from,'to',archive_to,'items',n))
      FROM (SELECT flyer_id,merchant,archive_from,archive_to,COUNT(*) AS n FROM cur ${history.sql} GROUP BY flyer_id,merchant,archive_from,archive_to)) AS history`
    : "";
  const termPredicates = (f.products ?? []).map((term) =>
    searchPredicate([term]),
  );
  const searchScope = buildWhere(f, "search");
  const searchSql = termPredicates.length
    ? `, (SELECT json_array(${termPredicates.map((p) => `COALESCE(SUM(CASE WHEN ${p.sql} THEN 1 ELSE 0 END),0)`).join(",")}) FROM cur ${searchScope.sql}) AS search_counts`
    : "";
  const sql = `${CURRENT_CTE.replace("cur AS (", "cur AS MATERIALIZED (")},
    filtered AS (SELECT * FROM cur ${main.sql}),
    paged AS (SELECT * FROM filtered ORDER BY ${f.average && f.average !== "any" && f.sort === "benchmark" ? "average_difference ASC, name COLLATE NOCASE ASC" : ORDER[f.sort]}, item_id ASC LIMIT ? OFFSET ?)
    SELECT (SELECT COUNT(*) FROM filtered) AS total,
      (SELECT COUNT(*) FROM ${f.average && f.average !== "any" ? "average_candidates" : "cur"}) AS total_current,
      (SELECT json_group_array(json_object(${object})) FROM paged) AS items,
      ${facetQueries.map((q) => q.sql).join(",")}${historySql}${searchSql}`;
  const result = db
    .prepare(sql)
    .get(
      ...main.params,
      f.limit,
      f.offset,
      ...facetQueries.flatMap((q) => q.params),
      ...(history?.params ?? []),
      ...(termPredicates.length
        ? [...termPredicates.flatMap((p) => p.params), ...searchScope.params]
        : []),
    ) as {
    total: number;
    total_current: number;
    items: string;
    categories: string;
    merchants: string;
    storage: string;
    comparison: string;
    history?: string;
    search_counts?: string;
  };
  const total = result.total;
  const searchCounts = JSON.parse(result.search_counts ?? "[]") as number[];
  const preview = referencePreviews(f.postal, f.province);
  const items = (JSON.parse(result.items) as FlyerItem[]).map((r) => {
    const item = withItemProvenance(
      decodeBenchmark({
        ...r,
        valid_from: toIso(r.valid_from),
        valid_to: toIso(r.valid_to),
      }),
    );
    const cached = averageRows?.get(r.item_id);
    return cached
      ? {
          ...item,
          benchmark: cached.benchmark ?? null,
          comparison_preview: cached.preview,
        }
      : preview(item);
  });

  const categories = (JSON.parse(result.categories) as Facet[]).sort(
    (a, b) => categoryOrder(a.value) - categoryOrder(b.value),
  );
  const storeLogos = new Map(
    (
      db.prepare("SELECT name, logo_url FROM merchants ORDER BY id").all() as {
        name: string;
        logo_url: string | null;
      }[]
    ).map((store) => [store.name, store.logo_url]),
  );
  const merchants = (JSON.parse(result.merchants) as Facet[])
    .map((store) => ({
      ...store,
      logoUrl: storeLogos.get(store.value) ?? null,
    }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  const storage = JSON.parse(result.storage) as Facet[];
  const comparison = JSON.parse(result.comparison) as Facet[];
  const totalCurrentItems =
    f.period === "current" && !f.weekly
      ? result.total_current
      : (
          db
            .prepare(
              `WITH ${VISIBLE_OFFERS_CTES} SELECT COUNT(*) AS n ${FROM} WHERE i.id IN (SELECT id FROM visible_offers) AND (${IS_CURRENT})`,
            )
            .get() as { n: number }
        ).n;
  const pastMonths =
    f.period === "past"
      ? (db
          .prepare(
            `WITH ${VISIBLE_OFFERS_CTES} SELECT substr(COALESCE(i.valid_to, f.valid_to),1,7) AS month,COUNT(*) AS items ${FROM}
     WHERE i.id IN (SELECT id FROM visible_offers) AND COALESCE(i.valid_to, f.valid_to) < datetime('now')
     GROUP BY month ORDER BY month DESC`,
          )
          .all() as { month: string; items: number }[])
      : undefined;
  const locations = db
    .prepare(
      "SELECT postal_code, region_slug FROM locations ORDER BY postal_code",
    )
    .all() as { postal_code: string; region_slug: string | null }[];
  const run = db
    .prepare(
      "SELECT finished_at, status, flyers_fetched, error_count FROM fetch_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1",
    )
    .get() as
    | {
        finished_at: string;
        status: string;
        flyers_fetched: number;
        error_count: number;
      }
    | undefined;

  return {
    items,
    total,
    ...(f.products
      ? {
          search: {
            terms: f.products.map((value, index) => ({
              value,
              count: searchCounts[index] ?? 0,
            })),
            focus: f.productFocus ?? null,
          },
        }
      : {}),
    facets: {
      categories,
      merchants,
      storage,
      comparison,
    },
    meta: {
      datasets: datasetMeta(),
      totalCurrentItems,
      period: f.period,
      totalPeriodItems: result.total_current,
      ...(f.weekly
        ? { currentWeek: currentFlyerWeek(), grouping: "week" as const }
        : {}),
      ...(pastMonths ? { pastMonths } : {}),
      ...(result.history
        ? {
            pastWeeks: summarizeWeeks(
              JSON.parse(result.history) as ArchiveWindow[],
              f.weekly ? currentFlyerWeek() : undefined,
            ),
            selectedWeek: f.week || null,
          }
        : {}),
      locations,
      lastRun: run
        ? { ...run, finished_at: toIso(run.finished_at) as string }
        : null,
    },
  };
}

function withIsoDates<
  T extends { valid_from: string | null; valid_to: string | null },
>(r: T): T {
  return { ...r, valid_from: toIso(r.valid_from), valid_to: toIso(r.valid_to) };
}

/** One item by id, whether or not its flyer is still valid. */
export function getItem(
  id: number,
  postal = "",
  referenceProvince = "",
): ItemDetail | null {
  const db = getDb();
  const b = comparisonSql(postal, referenceProvince);
  const row = db
    .prepare(
      `SELECT ${COLS}, ${b.cols}, CASE WHEN ${IS_CURRENT} THEN 1 ELSE 0 END AS is_current ${FROM} ${b.join} WHERE i.id = ?`,
    )
    .get(id) as
    (Omit<ItemDetail, "is_current"> & { is_current: number }) | undefined;
  if (!row) return null;
  return appliedReferences(
    postal,
    referenceProvince,
  )(
    withItemProvenance(
      decodeBenchmark(
        withIsoDates({ ...row, is_current: row.is_current === 1 }),
      ),
      true,
    ),
  );
}

/**
 * The same or a very similar product in other current flyers. Only items with the same
 * freshness and (when we have one) the same unit price basis, so the comparison is fair.
 */
export function findSimilar(
  item: ItemDetail,
  max = 10,
  postal = "",
  referenceProvince = "",
): FlyerItem[] {
  const mine = coreTokens(item.name);
  if (!mine.length) return [];
  const db = getDb();
  const CURRENT_CTE = currentCte(postal, referenceProvince);
  const probes = [...mine].sort((a, b) => b.length - a.length).slice(0, 3);
  const likes = probes.map(() => "name LIKE ? ESCAPE '\\'").join(" OR ");
  const rows = db
    .prepare(
      `${CURRENT_CTE} SELECT * FROM cur WHERE item_id != ? AND storage = ? AND category = ? AND (${likes}) LIMIT 400`,
    )
    .all(
      item.item_id,
      item.storage,
      item.category,
      ...probes.map((t) => `%${t.replace(/[\\%_]/g, "\\$&")}%`),
    ) as FlyerItem[];

  const mineSet = new Set(mine);
  return rows
    .filter((r) => compatibleQualifiers(item.name, r.name))
    .filter((r) => jaccard(mineSet, new Set(coreTokens(r.name))) >= 0.6)
    .filter((r) => !item.calc_unit || r.calc_unit === item.calc_unit)
    .sort(
      (a, b) =>
        (a.calc_unit_price ?? Infinity) - (b.calc_unit_price ?? Infinity) ||
        a.price! - b.price!,
    )
    .slice(0, max)
    .map(withIsoDates)
    .map(decodeBenchmark)
    .map((row) => withItemProvenance(row));
}

export function runQuery(
  f: Filters,
  custom: CustomReference[] = [],
): ItemsResponse {
  return getDb().transaction(() => queryInTransaction(f, custom))();
}

export interface PlannerSearch {
  key: string;
  query: string;
  kind: "product" | "brand" | "category";
  store: string;
}
/** Read-only planner lookup: all published offers through next week, including saved expired rows. */
export function plannerOffers(
  requests: PlannerSearch[],
  ids: number[],
  postal: string,
) {
  const db = getDb();
  const hydrate = (row: unknown): FlyerItem => {
    const {
      repeat_key,
      repeat_ids,
      repeat_rank: _rank,
      items_fetched_at,
      ...i
    } = row as FlyerItem & {
      repeat_key: string;
      repeat_ids?: string;
      repeat_rank?: number;
    };
    return withItemProvenance({
      ...i,
      valid_from: toIso(i.valid_from),
      valid_to: toIso(i.valid_to),
      items_fetched_at: toIso(items_fetched_at ?? null),
      comparison_group: {
        key: createHash("sha256").update(repeat_key).digest("hex"),
        source_item_ids: repeat_ids ? JSON.parse(repeat_ids) : [i.item_id],
      },
      benchmark: null,
    });
  };
  const results: Record<string, { items: FlyerItem[]; truncated: boolean }> =
    {};
  return db.transaction(() => {
    for (const r of requests) {
      const clauses = [
        "i.id IN (SELECT id FROM visible_offers)",
        "COALESCE(i.valid_to,f.valid_to,'9999-12-31') >= datetime('now','-1 day')",
        "COALESCE(i.valid_from,f.valid_from,'0001-01-01') <= datetime('now','+8 days')",
      ];
      const args: (string | number)[] = [];
      if (r.kind === "category") {
        clauses.push(`COALESCE(${MANUAL_CATEGORY_SQL},i.category) = ?`);
        args.push(r.query);
      } else {
        const tokens = r.query.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
        if (!tokens.length) {
          results[r.key] = { items: [], truncated: false };
          continue;
        }
        for (const t of tokens.slice(0, 12)) {
          clauses.push(
            `(COALESCE(${PRODUCT_NAME_SQL},'')||' '||COALESCE(${PRODUCT_BRAND_SQL},'')) LIKE ? ESCAPE '\\'`,
          );
          args.push(`%${t.replace(/[\\%_]/g, "\\$&")}%`);
        }
      }
      if (r.store) {
        clauses.push("m.name = ?");
        args.push(r.store);
      }
      if (postal) {
        clauses.push(
          "f.id IN (SELECT fl.flyer_id FROM flyer_locations fl JOIN locations l ON l.id=fl.location_id WHERE l.postal_code=?)",
        );
        args.push(postal);
      }
      const preferredIds = ids.length
        ? `CASE WHEN item_id IN (${ids.map(() => "?").join(",")}) THEN 0 ELSE 1 END,`
        : "";
      const rows = db
        .prepare(
          `WITH ${VISIBLE_OFFERS_CTES}, planner_candidates AS MATERIALIZED (
            SELECT ${COLS},f.items_fetched_at,${WATCHLIST_REPEAT_KEY_SQL} AS repeat_key
            ${FROM} WHERE ${clauses.join(" AND ")}
          ), planner_ranked AS (
            SELECT *,ROW_NUMBER() OVER (PARTITION BY repeat_key ORDER BY
              ${preferredIds}item_id) AS repeat_rank
            FROM planner_candidates
          ), planner_groups AS (
            SELECT repeat_key,json_group_array(item_id) AS repeat_ids
            FROM (SELECT repeat_key,item_id FROM planner_candidates ORDER BY item_id)
            GROUP BY repeat_key
          ) SELECT ranked.*,grouped.repeat_ids FROM planner_ranked ranked
            JOIN planner_groups grouped USING(repeat_key) WHERE repeat_rank=1
            ORDER BY ${preferredIds}calc_unit_price IS NULL,calc_unit_price,price,item_id LIMIT 501`,
        )
        .all(...args, ...ids, ...ids);
      results[r.key] = {
        items: rows.slice(0, 500).map(hydrate),
        truncated: rows.length > 500,
      };
    }
    const saved = ids.length
      ? db
          .prepare(
            `SELECT ${COLS},f.items_fetched_at,${WATCHLIST_REPEAT_KEY_SQL} AS repeat_key ${FROM} WHERE i.id IN (${ids.map(() => "?").join(",")})`,
          )
          .all(...ids)
          .map(hydrate)
      : [];
    const stores = (
      db
        .prepare(
          `SELECT DISTINCT m.name ${FROM} WHERE ${IS_CURRENT} ORDER BY m.name`,
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    return { results, saved, stores, checkedAt: new Date().toISOString() };
  })();
}

/** One bounded cart batch, reusing the same freshness/evidence checks as item pages. */
export function cartSnapshot(
  ids: number[],
  postal: string,
  referenceProvince: string,
) {
  const db = getDb();
  return db.transaction(() => {
    const b = comparisonSql(postal, referenceProvince);
    const rows = ids.length
      ? db
          .prepare(
            `SELECT ${COLS},${b.cols},CASE WHEN ${IS_CURRENT} THEN 1 ELSE 0 END AS is_current ${FROM} ${b.join} WHERE i.id IN (${ids.map(() => "?").join(",")})`,
          )
          .all(...ids)
      : [];
    const items = rows.map((r) => {
      const row = r as Omit<ItemDetail, "is_current"> & { is_current: number };
      return withItemProvenance(
        decodeBenchmark(
          withIsoDates({ ...row, is_current: row.is_current === 1 }),
        ),
      );
    });
    const flyers = [...new Set(items.map((i) => i.flyer_id))];
    const locations = flyers.length
      ? (db
          .prepare(
            `SELECT fl.flyer_id,l.postal_code FROM flyer_locations fl JOIN locations l ON l.id=fl.location_id WHERE fl.flyer_id IN (${flyers.map(() => "?").join(",")})`,
          )
          .all(...flyers) as { flyer_id: number; postal_code: string }[])
      : [];
    const scopes: Record<number, string> = {};
    for (const item of items) {
      const possible = new Set(
        locations
          .filter((l) => l.flyer_id === item.flyer_id)
          .map((l) => province(l.postal_code)),
      );
      scopes[item.item_id] =
        referenceArea(referenceProvince) ||
        (postal
          ? province(postal)
          : possible.size === 1
            ? [...possible][0]
            : "CA");
    }
    return {
      items,
      scopes,
      generation: datasetMeta().statscan?.generation_id ?? null,
    };
  })();
}
