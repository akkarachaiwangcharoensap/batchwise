import type { StatscanObservation } from "./statscan-types";

/** Source flags are quality metadata, not product-match confidence. */
export function observationFlags(row: StatscanObservation): string {
  return [
    row.status === "E" ? "E (use with caution)" : row.status,
    row.symbol === "E" ? "E (use with caution)" : row.symbol,
    row.terminated ? `Terminated: ${row.terminated}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function usableObservation(row: StatscanObservation): boolean {
  return (
    row.comparable === 1 &&
    !row.terminated &&
    [row.status, row.symbol].every((flag) =>
      ["", "A", "B", "C", "D", "E", "p", "r"].includes(flag),
    ) &&
    row.canonical_price != null &&
    Number.isFinite(row.canonical_price) &&
    row.canonical_price > 0
  );
}
