import type { Benchmark, BenchmarkLookup, FlyerItem } from "./types";
import type { PersonalChoice } from "./benchmark-display";
import {
  choicePricingMode,
  resolveFlyerPrice,
  storedQuantityProblem,
} from "./benchmark-display";
import {
  customPrice,
  customProduct,
  type CustomReference,
} from "./custom-references";

export function customLookup(
  reference: CustomReference | undefined,
): BenchmarkLookup {
  const price = reference ? customPrice(reference) : null;
  return {
    products: [],
    selected: reference ? customProduct(reference) : null,
    observation:
      reference && price
        ? {
            value: reference.price,
            canonical_price: price.price,
            ref_month: reference.date ? reference.date.slice(0, 7) : "",
            geography: reference.area || "Custom estimate",
            geography_id: "custom",
            status: "",
            symbol: "",
            province_code: "custom",
          }
        : null,
    generation: reference ? JSON.stringify(reference) : "custom:deleted",
    scope: "custom",
    history: [],
    stale: false,
    conditional: false,
    safeStoredQuantity: true,
    reason: null,
  };
}
/** Resolve the current library value, never a cached custom price or StatCan generation. */
export function customComparison(
  item: FlyerItem,
  choice: PersonalChoice,
  reference: CustomReference | undefined,
): Benchmark | null {
  reference ??= choice.customReference;
  if (!reference) return null;
  const basis = customPrice(reference);
  const pricing = resolveFlyerPrice({
    item,
    quantity: choice.quantity,
    quantityUnit: choice.quantityUnit,
    mode: choicePricingMode(choice),
    canonicalUnit: basis.unit,
    safeStoredQuantity: !storedQuantityProblem(item),
  });
  const difference = pricing.price == null ? null : pricing.price - basis.price;
  const pct = difference == null ? null : (difference / basis.price) * 100;
  return {
    source: "custom",
    product_id: reference.id,
    product_name: reference.name,
    method: "personal_override",
    match_kind: "approximate",
    score: 0,
    confidence: "low",
    tokens: [],
    explanation:
      "Custom estimate selected for this listing; approximate and not independently verified.",
    unit: basis.unit,
    unit_quantity: basis.quantity,
    source_unit: customProduct(reference).source_unit,
    source_price: reference.price,
    benchmark_price: basis.price,
    flyer_price: pricing.price,
    basis:
      pricing.from === "default" || choice.assumed
        ? "Assumed per-unit basis"
        : "Selected comparison basis",
    geography: reference.area || "Custom estimate",
    geography_id: null,
    requested_scope: "custom",
    fallback: false,
    reference_month: reference.date ? reference.date.slice(0, 7) : null,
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
      pricing.reason || "Calculated against the selected custom estimate.",
    conditional:
      /\b(?:members?|limit|when you buy|minimum|must buy)\b|\d\s*(?:\/|for)\s*\$/i.test(
        [
          item.name,
          item.description,
          item.sale_story,
          item.pre_price_text,
          item.post_price_text,
        ].join(" "),
      ),
    stale: false,
    quality_flags: [],
    generation: JSON.stringify(reference),
  };
}
