import {
  benchmarkBasis,
  displayedPrice,
  matchKind,
} from "@/lib/benchmark-display";
import type { Benchmark } from "@/lib/types";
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
    b.status === "near_benchmark" ? "=" : b.percent_difference < 0 ? "↓" : "↑";
  return (
    <p
      className={`benchmark-badge ${b.status === "above_benchmark" ? "benchmark-badge--above" : b.status === "near_benchmark" ? "benchmark-badge--near" : ""} ${b.confidence !== "high" || matchKind(b) === "approximate" ? "benchmark-badge--guess" : ""}`}
    >
      <span>
        {arrow} {Math.abs(b.percent_difference).toFixed(0)}%{" "}
        {b.status === "near_benchmark"
          ? "near"
          : b.percent_difference < 0
            ? "below"
            : "above"}{" "}
        {b.source === "custom" ? "Custom estimate" : "StatCan avg"}{" "}
        <small>
          ({b.method === "reference_preview" ? "estimate" : "reference"})
        </small>
      </span>
      {b.price_assumption && (
        <small className="benchmark-badge__assumption">
          {b.price_assumption} · verify flyer
        </small>
      )}
      {b.reference_note && <small>{b.reference_note}</small>}
      <small>
        {b.method === "personal_override"
          ? "Your reference"
          : b.method === "analysis_custom_fallback"
            ? "Automatic reference"
            : "Reference"}
        : {displayedPrice(b.benchmark_price, benchmarkBasis(b))} · {b.geography}{" "}
        · {b.reference_month}
        {matchKind(b) === "approximate" ? " · approximate product" : ""}
        {b.stale ? " · older data" : ""}
        {b.conditional ? " · check flyer terms" : ""}
      </small>
    </p>
  );
}
