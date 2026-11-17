import {
  initialPriceUnit,
  resolveFlyerPrice,
  storedQuantityProblem,
  type PricingMode,
} from "./benchmark-display";
import type { Benchmark, BenchmarkLookup, FlyerItem } from "./types";

/** Shared arithmetic for the item editor and explicitly labelled display previews. */
export function referenceComparison(
  item: FlyerItem,
  lookup: BenchmarkLookup,
  options: {
    quantity?: string;
    quantityUnit?: string;
    pricingMode?: PricingMode;
    assumed?: boolean;
    kind?: "exact" | "approximate";
    source?: "statscan" | "custom";
    method?: "personal_override" | "reference_preview";
  } = {},
): Benchmark | null {
  const selected = lookup.selected;
  if (!selected) return null;
  const quantity = options.quantity ?? "";
  const quantityUnit = options.quantityUnit ?? initialPriceUnit(item);
  const pricing = resolveFlyerPrice({
    item,
    quantity,
    quantityUnit,
    mode:
      options.pricingMode ?? (storedQuantityProblem(item) ? "rate" : "stored"),
    canonicalUnit: selected.canonical_unit,
    safeStoredQuantity:
      lookup.safeStoredQuantity && !storedQuantityProblem(item),
  });
  const observation = lookup.observation;
  const assumed = pricing.from === "default" || !!options.assumed;
  const difference =
    pricing.price != null && observation
      ? pricing.price - observation.canonical_price
      : null;
  const pct =
    difference != null &&
    observation?.canonical_price &&
    observation.canonical_price > 0
      ? (difference / observation.canonical_price) * 100
      : null;
  return {
    source: options.source ?? "statscan",
    product_id: selected.product_id,
    product_name: selected.display_name,
    method: options.method ?? "personal_override",
    score: 0,
    confidence: "low",
    tokens: [],
    explanation:
      options.method === "reference_preview"
        ? "Display estimate using the matched reference and the item view’s labelled price basis; not an approved flyer quantity."
        : "Product mapping selected and confirmed by you; it is not independently verified.",
    unit: selected.canonical_unit,
    unit_quantity: selected.unit_quantity,
    source_unit: selected.source_unit,
    source_price: observation?.value ?? null,
    flyer_price: pricing.price,
    benchmark_price: observation?.canonical_price ?? null,
    basis: pricing.quantity
      ? `${assumed ? "Assumed per-unit basis" : "Selected quantity"}: ${pricing.quantity} ${pricing.unit} for the stated $${item.price?.toFixed(2)} offer`
      : item.calc_basis,
    ...(assumed
      ? {
          price_assumption: `Assuming $${item.price?.toFixed(2)} per ${pricing.unit}`,
        }
      : {}),
    geography: observation?.geography ?? null,
    geography_id: observation?.geography_id ?? null,
    reference_month: observation?.ref_month ?? null,
    difference,
    percent_difference: pct,
    status:
      pct == null
        ? "not_comparable"
        : Math.abs(pct) <= 3
          ? "near_benchmark"
          : pct < 0
            ? "below_benchmark"
            : "above_benchmark",
    reason:
      pct == null
        ? "No comparable benchmark or compatible quantity."
        : options.method === "reference_preview"
          ? "Calculated preview; verify the assumed pricing unit in the flyer."
          : "Calculated using your confirmed mapping.",
    conditional: lookup.conditional,
    stale: lookup.stale,
    quality_flags: [observation?.status, observation?.symbol].filter(
      Boolean,
    ) as string[],
    requested_scope: lookup.scope,
    fallback:
      options.source !== "custom" &&
      !!observation &&
      observation.province_code !== lookup.scope,
    generation: lookup.generation,
    match_kind: options.kind ?? "approximate",
  };
}
