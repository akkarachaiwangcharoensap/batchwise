import { usableObservation } from "./statscan-display";
import type { StatscanObservation, StatscanProduct } from "./statscan-types";

const publishedUnits = new Map([
  ["per_100g", ["kg", "g"]],
  ["per_100ml", ["l", "ml"]],
  ["per_each", ["dozen", "unit", "each", "bag", "bags"]],
]);

/** Shopping references require a usable observation with an explicit published basis. */
export function usableReferencePrice(
  product: StatscanProduct,
  row: StatscanObservation,
): row is StatscanObservation & { value: number } {
  return (
    product.unit_quantity != null &&
    Number.isFinite(product.unit_quantity) &&
    product.unit_quantity > 0 &&
    !!publishedUnits
      .get(product.canonical_unit ?? "")
      ?.includes(product.source_unit ?? "") &&
    usableObservation(row) &&
    row.value != null &&
    Number.isFinite(row.value) &&
    row.value > 0
  );
}
