import type { Benchmark } from "@/lib/types";
import {
  benchmarkBasis,
  displayedPrice,
  matchKind,
} from "@/lib/benchmark-display";
import { referenceMonth } from "@/lib/reference-geography";
export default function CartBenchmark({
  benchmark: b,
}: {
  benchmark: Benchmark | null;
}) {
  const hasReference =
    b?.benchmark_price != null &&
    Number.isFinite(b.benchmark_price) &&
    b.benchmark_price > 0;
  if (!b?.product_id || !hasReference)
    return <p className="cart-no-reference">No comparable benchmark</p>;
  const basis = benchmarkBasis(b);
  const comparable =
    b.flyer_price != null &&
    Number.isFinite(b.flyer_price) &&
    b.flyer_price > 0;
  const difference = comparable ? b.flyer_price! - b.benchmark_price! : null;
  const percent =
    difference == null ? null : (difference / b.benchmark_price!) * 100;
  const notes = [
    b.method === "personal_override" ? "Your reference" : null,
    matchKind(b) === "approximate" ? "Approximate product match" : null,
    b.fallback ? "Canada fallback" : null,
    b.stale ? "Older reference data" : null,
    b.conditional ? "Check flyer conditions" : null,
    b.basis?.startsWith("Assumed per-unit basis")
      ? "Assumed pricing unit"
      : null,
    b.quality_flags?.length
      ? `Source flags: ${b.quality_flags.join(", ")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="cart-benchmark">
      <div className="cart-reference-prices">
        {comparable ? (
          <span>
            Flyer <strong>{displayedPrice(b.flyer_price, basis)}</strong>
          </span>
        ) : null}
        <span>
          {b.source === "custom" ? "Custom · Your estimate" : "StatCan avg"}{" "}
          <strong>{displayedPrice(b.benchmark_price, basis)}</strong>
        </span>
      </div>
      {percent != null && difference != null ? (
        <p
          className={`cart-difference ${difference > 0 ? "is-above" : difference === 0 ? "is-equal" : ""}`}
        >
          <strong>
            {Math.abs(percent).toFixed(1)}%{" "}
            {difference < 0 ? "below" : difference > 0 ? "above" : "equal to"}{" "}
            average
          </strong>
          <span>
            {displayedPrice(Math.abs(difference), basis)}{" "}
            {difference < 0 ? "less" : difference > 0 ? "more" : "difference"}{" "}
            (calculated)
          </span>
        </p>
      ) : (
        <p className="text-xs text-muted">
          No comparable flyer quantity. View item details to add one.
        </p>
      )}
      <p className="text-xs text-muted">
        {b.product_name} · {b.geography ?? "Region unavailable"} ·{" "}
        {referenceMonth(b.reference_month)}
      </p>
      {notes ? <p className="text-[11px] text-muted">{notes}</p> : null}
    </div>
  );
}
