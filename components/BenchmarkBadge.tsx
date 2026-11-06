import type { Benchmark } from "@/lib/types";
export default function BenchmarkBadge({
  benchmark: b,
}: {
  benchmark: Benchmark | null | undefined;
}) {
  if (!b || b.percent_difference == null || !b.reference_month) return null;
  const arrow =
    b.status === "near_benchmark" ? "=" : b.percent_difference < 0 ? "↓" : "↑";
  return (
    <p
      className={`benchmark-badge ${b.confidence !== "high" ? "benchmark-badge--guess" : ""}`}
    >
      <span>
        {arrow} {Math.abs(b.percent_difference).toFixed(0)}%{" "}
        {b.status === "near_benchmark"
          ? "near"
          : b.percent_difference < 0
            ? "below"
            : "above"}{" "}
        StatCan avg <small>(calculated)</small>
      </span>
      <small>
        {b.geography} · {b.reference_month} · {b.confidence} confidence
        {b.conditional ? " · conditional offer" : ""}
        {b.stale ? " · older data" : ""}
        {b.quality_flags.length ? ` · ${b.quality_flags.join(", ")}` : ""}
      </small>
    </p>
  );
}
