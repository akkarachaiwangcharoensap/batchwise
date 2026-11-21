import { referenceArea } from "./reference-geography";
import { getDb, hasDataset } from "./db";
import { province } from "./benchmark";
import { storedQuantityProblem } from "./benchmark-display";
import type { FlyerItem, BenchmarkProduct, BenchmarkLookup } from "./types";

export function hasPurchaseConditions(item: FlyerItem): boolean {
  return (
    /\b(?:members?|membres?|limit|limite|when you buy|minimum|must buy)\b|\d\s*(?:\/|for|pour)\s*\$/i.test(
      [
        item.name,
        item.description,
        item.pre_price_text,
        item.post_price_text,
        item.sale_story,
      ]
        .filter(Boolean)
        .join(" "),
    ) || /\d+\s*(\/|for)/.test(item.pre_price_text ?? "")
  );
}

export function lookupBenchmark(
  item: FlyerItem & { flyer_id: number },
  productId: string | null,
  postal: string,
  referenceProvince = "",
  includeCatalog = true,
): BenchmarkLookup | null {
  if (!hasDataset("statscan")) return null;
  const db = getDb();
  const source = db
    .prepare(
      "SELECT generation_id FROM statscan.ingest_runs ORDER BY id DESC LIMIT 1",
    )
    .get() as { generation_id: string };
  const projection =
    "SELECT product_id,display_name,original_label,canonical_unit,unit_quantity,source_unit,category FROM statscan.products";
  const products = (
    includeCatalog
      ? db.prepare(projection + " ORDER BY display_name,unit_quantity").all()
      : db.prepare(projection + " WHERE product_id=?").all(productId)
  ) as BenchmarkProduct[];
  const selected = products.find((p) => p.product_id === productId) ?? null;
  const normalized = postal.replace(/\s/g, "").toUpperCase();
  const locations = db
    .prepare(
      "SELECT l.postal_code FROM locations l JOIN flyer_locations fl ON fl.location_id=l.id WHERE fl.flyer_id=?",
    )
    .all(item.flyer_id) as { postal_code: string }[];
  const scopes = new Set(locations.map((l) => province(l.postal_code)));
  const scope =
    referenceArea(referenceProvince) ||
    (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(normalized)
      ? province(normalized)
      : scopes.size === 1
        ? [...scopes][0]
        : "CA");
  const until = (item.valid_from ?? new Date().toISOString()).slice(0, 7);
  const month = (
    db
      .prepare(
        "SELECT MAX(ref_month) AS month FROM statscan.prices WHERE ref_month<=?",
      )
      .get(until) as { month: string | null }
  ).month;
  const observation =
    selected && month
      ? ((db
          .prepare(
            `SELECT p.value,p.canonical_price,p.ref_month,p.geography_id,p.status,p.symbol,g.original_label AS geography,g.province_code FROM statscan.prices p JOIN statscan.geographies g USING(geography_id) WHERE p.product_id=? AND p.ref_month=? AND p.comparable=1 AND p.canonical_price>0 AND g.kind IN ('country','province') AND g.province_code IN (?,'CA') ORDER BY CASE WHEN g.province_code=? THEN 0 ELSE 1 END LIMIT 1`,
          )
          .get(
            selected.product_id,
            month,
            scope,
            scope,
          ) as BenchmarkLookup["observation"]) ?? null)
      : null;
  const reason = storedQuantityProblem(item);
  return {
    products,
    generation: source.generation_id,
    selected,
    observation,
    scope,
    stale:
      !!month &&
      (Date.parse(item.valid_from ?? new Date().toISOString()) -
        Date.parse(month + "-01T00:00:00Z")) /
        86400000 >
        (Number(process.env.BENCHMARK_MAX_AGE_DAYS) || 120),
    conditional: hasPurchaseConditions(item),
    safeStoredQuantity: !reason,
    reason,
    history:
      includeCatalog && selected && month
        ? (db
            .prepare(
              `SELECT ref_month AS month,canonical_price AS value,status||symbol AS flags FROM statscan.prices WHERE product_id=? AND geography_id=? AND ref_month<=? ORDER BY ref_month DESC`,
            )
            .all(
              selected.product_id,
              observation?.geography_id ??
                (
                  db
                    .prepare(
                      "SELECT geography_id FROM statscan.geographies WHERE province_code=? AND kind IN ('country','province') LIMIT 1",
                    )
                    .get(scope) as { geography_id: string } | undefined
                )?.geography_id ??
                "11",
              month,
            ) as BenchmarkLookup["history"])
        : [],
  };
}
