import { benchmarkBasis, matchKind } from "@/lib/benchmark-display";
import type { Benchmark } from "@/lib/types";
import PriceComparisonBars from "./PriceComparisonBars";
export default function BenchmarkBadge({
  benchmark: b,
}: {
  benchmark: Benchmark | null | undefined;
}) {
  if (
    b?.method === "analysis_custom_fallback" &&
    b.percent_difference == null &&
    b.product_name
  )
    return (
      <p className="benchmark-badge benchmark-badge--guess">
        <span>Custom reference: {b.product_name}</span>
        <small>Confirm the flyer price and quantity to compare.</small>
        {b.reference_note && <small>{b.reference_note}</small>}
      </p>
    );
  if (
    !b ||
    b.percent_difference == null ||
    (!b.reference_month && b.source !== "custom")
  )
    return null;
  const arrow =
    b.percent_difference === 0 ? "=" : b.percent_difference < 0 ? "↓" : "↑";
  const magnitude = Math.abs(b.percent_difference);
  const percent =
    magnitude > 0 && magnitude < 0.1
      ? "<0.1"
      : magnitude.toFixed(magnitude > 0 && magnitude < 1 ? 1 : 0);
  return (
    <div
      className={`benchmark-badge ${b.status === "above_benchmark" ? "benchmark-badge--above" : b.status === "near_benchmark" ? "benchmark-badge--near" : ""} ${b.confidence !== "high" || matchKind(b) === "approximate" ? "benchmark-badge--guess" : ""}`}
    >
      <span>
        {arrow} {percent}%{" "}
        {b.percent_difference === 0
          ? "equal to"
          : b.percent_difference < 0
            ? "below"
            : "above"}{" "}
        {b.source === "custom" ? "Custom estimate" : "StatCan avg"}
      </span>
      <strong className="benchmark-badge__product">
        Reference: {b.product_name}
      </strong>
      <PriceComparisonBars
        compact
        flyer={b.flyer_price}
        reference={b.benchmark_price}
        basis={benchmarkBasis(b)}
        referenceLabel={
          b.source === "custom" ? "Custom estimate" : "StatCan average"
        }
      />
      {b.price_assumption && (
        <small className="benchmark-badge__assumption">
          {b.price_assumption}
        </small>
      )}
      {b.reference_note && <small>{b.reference_note}</small>}
      <small>
        {b.geography} · {b.reference_month}
        {b.confidence !== "none" ? ` · ${b.confidence} confidence` : ""}
        {matchKind(b) === "approximate" ? " · approximate product" : ""}
        {b.stale ? " · older data" : ""}
        {b.conditional ? " · check flyer terms" : ""}
      </small>
    </div>
  );
}
