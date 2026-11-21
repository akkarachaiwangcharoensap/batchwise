import {
  benchmarkReady,
  currentBuild,
  flyerSignature,
  getDb,
  hasDataset,
} from "./db";
import { categoryRevision } from "./category-overrides";
import {
  EFFECTIVE_PRICE_SQL,
  EFFECTIVE_UNIT_PRICE_SQL,
  MANUAL_PRICE_SQL,
  priceRevision,
} from "./price-overrides";
import { sharedComparisonRevision } from "./shared-comparisons";
import { referenceArea } from "./reference-geography";
import type { Benchmark, DatasetMeta } from "./types";
import {
  PRODUCT_COMPARE_CHANGED_SQL,
  PRODUCT_PATCH_SQL,
  PRODUCT_UNIT_PRICE_SQL,
  PRODUCT_UNIT_SQL,
  productRevision,
  PRODUCT_CATEGORY_SQL,
  PRODUCT_IDENTITY_SQL,
  PRODUCT_PRICE_SQL,
  PRODUCT_BASIS_SQL,
  PRODUCT_POST_SQL,
  PRODUCT_NAME_SQL,
  PRODUCT_DESCRIPTION_SQL,
  PRODUCT_BRAND_SQL,
} from "./product-details";
export const COMPARISON_STATUSES = [
  "below_benchmark",
  "near_benchmark",
  "above_benchmark",
  "not_comparable",
  "no_benchmark",
] as const;
export const STATUS_LABELS: Record<string, string> = {
  below_benchmark: "Below average",
  near_benchmark: "Near average",
  above_benchmark: "Above average",
  not_comparable: "Not comparable",
  no_benchmark: "No benchmark",
};
export function province(postal: string): string {
  const p = postal.replace(/\s/g, "").toUpperCase();
  if (p.startsWith("X"))
    return (
      (
        {
          X0A: "NU",
          X0B: "NU",
          X0C: "NU",
          X0E: "NT",
          X0G: "NT",
          X1A: "NT",
        } as Record<string, string>
      )[p.slice(0, 3)] ?? "CA"
    );
  return (
    (
      {
        A: "NL",
        B: "NS",
        C: "PE",
        E: "NB",
        G: "QC",
        H: "QC",
        J: "QC",
        K: "ON",
        L: "ON",
        M: "ON",
        N: "ON",
        P: "ON",
        R: "MB",
        S: "SK",
        T: "AB",
        V: "BC",
        Y: "YT",
      } as Record<string, string>
    )[p[0]] ?? "CA"
  );
}
export function comparisonSql(
  postal: string,
  referenceProvince = "",
): { cols: string; join: string } {
  const ready = benchmarkReady();
  const normalizedPostal = postal.replace(/\s/g, "").toUpperCase();
  const scope =
    referenceArea(referenceProvince) ||
    (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(normalizedPostal)
      ? province(normalizedPostal)
      : "DEFAULT");
  const generation = hasDataset("statscan")
    ? ((
        getDb()
          .prepare(
            "SELECT generation_id FROM statscan.ingest_runs ORDER BY id DESC LIMIT 1",
          )
          .get() as { generation_id: string } | undefined
      )?.generation_id ?? "")
    : "";
  const original = `json_array(i.id,i.name,${EFFECTIVE_PRICE_SQL},i.calc_unit,${EFFECTIVE_UNIT_PRICE_SQL},COALESCE(i.valid_from,f.valid_from),COALESCE(i.valid_to,f.valid_to),i.description,i.brand,i.pre_price_text,i.post_price_text,i.sale_story)`;
  const effective = `json_object('name',${PRODUCT_NAME_SQL},'brand',${PRODUCT_BRAND_SQL},'description',${PRODUCT_DESCRIPTION_SQL},'price',${PRODUCT_PRICE_SQL},'calc_unit',${PRODUCT_UNIT_SQL},'calc_unit_price',${PRODUCT_UNIT_PRICE_SQL},'calc_basis',${PRODUCT_BASIS_SQL},'post_price_text',${PRODUCT_POST_SQL})`;
  const shared = `CASE WHEN i.id IN (SELECT value FROM json_each(shared_comparison_ids())) THEN shared_comparison(${original},${effective},'${generation.replaceAll("'", "''")}','${scope === "DEFAULT" ? "" : scope}',json_extract(${PRODUCT_PATCH_SQL},'$.revision')) END`;
  if (!ready)
    return {
      cols: `${shared} AS benchmark_json, COALESCE(json_extract(${shared},'$.status'),'no_benchmark') AS benchmark_status, COALESCE(json_extract(${shared},'$.confidence'),'none') AS benchmark_confidence, json_extract(${shared},'$.percent_difference') AS benchmark_difference, 0 AS benchmark_safe`,
      join: "",
    };
  const edited = `${MANUAL_PRICE_SQL} IS NOT NULL OR ${PRODUCT_COMPARE_CHANGED_SQL} OR ${shared} IS NOT NULL`;
  const automaticPayload = `CASE WHEN ${PRODUCT_COMPARE_CHANGED_SQL} THEN product_benchmark(b.payload,${PRODUCT_PATCH_SQL},${PRODUCT_UNIT_PRICE_SQL},${PRODUCT_UNIT_SQL}) WHEN ${MANUAL_PRICE_SQL} IS NOT NULL THEN corrected_benchmark(b.payload,${MANUAL_PRICE_SQL},i.price) ELSE b.payload END`;
  const payload = `COALESCE(${shared},${automaticPayload})`;
  const status = `CASE WHEN ${edited} THEN COALESCE(json_extract(${payload},'$.status'),'no_benchmark') ELSE COALESCE(b.status,'no_benchmark') END`;
  return {
    cols: `${payload} AS benchmark_json, ${status} AS benchmark_status, CASE WHEN ${edited} THEN COALESCE(json_extract(${payload},'$.confidence'),'none') ELSE b.confidence END AS benchmark_confidence, CASE WHEN ${edited} THEN json_extract(${payload},'$.percent_difference') ELSE b.percent_difference END AS benchmark_difference, CASE WHEN ${shared} IS NOT NULL THEN 0 WHEN ${status} IN ('below_benchmark','near_benchmark','above_benchmark') THEN b.safe_savings ELSE 0 END AS benchmark_safe`,
    join: `LEFT JOIN benchmark.comparisons b ON b.flyer_item_id=i.id AND b.scope_code='${scope}' AND b.content_hash IS i.content_hash AND b.calc_unit IS i.calc_unit AND b.calc_unit_price IS i.calc_unit_price AND b.category=${PRODUCT_CATEGORY_SQL} AND ${PRODUCT_IDENTITY_SQL} IS NULL AND b.storage=i.storage AND b.category_confidence IS i.category_confidence AND b.source_flyer_id=f.source_flyer_id AND b.source_item_id=i.source_item_id AND b.effective_from IS COALESCE(i.valid_from,f.valid_from) AND b.effective_to IS COALESCE(i.valid_to,f.valid_to)`,
  };
}
export function decodeBenchmark<T>(
  row: T,
): T & { benchmark: Benchmark | null } {
  const data = row as T & {
    benchmark_json?: string | null;
    benchmark_status?: string;
    benchmark_confidence?: string;
    benchmark_difference?: number;
    benchmark_safe?: number;
    browse_non_food?: number;
  };
  const {
    benchmark_json,
    benchmark_status: _status,
    benchmark_confidence: _confidence,
    benchmark_difference: _difference,
    benchmark_safe: _safe,
    browse_non_food: _food,
    ...rest
  } = data;
  return {
    ...rest,
    benchmark: benchmark_json
      ? (JSON.parse(benchmark_json) as Benchmark)
      : null,
  } as T & { benchmark: Benchmark | null };
}
export function datasetMeta(): DatasetMeta {
  const build = currentBuild();
  const ready = benchmarkReady();
  const source = hasDataset("statscan")
    ? ((getDb()
        .prepare(
          "SELECT finished_at,release_date,(SELECT MAX(ref_month) FROM statscan.prices) AS latest_month,rows_read,generation_id FROM statscan.ingest_runs WHERE EXISTS(SELECT 1 FROM statscan.prices) ORDER BY id DESC LIMIT 1",
        )
        .get() as DatasetMeta["statscan"]) ?? null)
    : null;
  return {
    generation: `${flyerSignature()}:${source?.generation_id ?? "missing"}:${build?.generation_id ?? "missing"}:${ready}:${categoryRevision()}:${priceRevision()}:${productRevision()}:${sharedComparisonRevision()}`,
    statscan: source,
    matcher: build ? { ...build, ready } : null,
  };
}
export interface HistoryPoint {
  month: string;
  value: number | null;
  unit: string;
  flags: string;
}
export function benchmarkExtras(benchmark: Benchmark | null): {
  history: HistoryPoint[];
  geographies: { name: string; month: string; value: number | null }[];
} {
  if (!benchmark?.product_id || !hasDataset("statscan"))
    return { history: [], geographies: [] };
  const db = getDb();
  return {
    history: db
      .prepare(
        `SELECT p.ref_month AS month,p.canonical_price AS value,pr.canonical_unit AS unit,p.status||p.symbol AS flags FROM statscan.prices p JOIN statscan.products pr USING(product_id) WHERE p.product_id=? AND p.geography_id=? AND p.ref_month<=? ORDER BY p.ref_month DESC LIMIT 12`,
      )
      .all(
        benchmark.product_id,
        benchmark.geography_id ?? "",
        benchmark.reference_month ?? "",
      ) as HistoryPoint[],
    geographies: db
      .prepare(
        `SELECT g.original_label AS name,p.ref_month AS month,p.canonical_price AS value FROM statscan.latest_prices p JOIN statscan.geographies g USING(geography_id) WHERE p.product_id=? ORDER BY g.original_label`,
      )
      .all(benchmark.product_id) as {
      name: string;
      month: string;
      value: number | null;
    }[],
  };
}
