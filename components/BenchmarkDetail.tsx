import DisclosureTitle from "@/components/DisclosureTitle";
import { benchmarkExtras, STATUS_LABELS } from "@/lib/benchmark";
import {
  benchmarkBasis,
  displayedPrice,
  matchKind,
} from "@/lib/benchmark-display";
import type { Benchmark } from "@/lib/types";
import ReferenceTrend from "./ReferenceTrend";
import Link from "next/link";
export function StatCanAttribution({ month }: { month?: string | null }) {
  return (
    <p className="fineprint">
      Adapted from{" "}
      <a
        href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501"
        target="_blank"
        rel="noreferrer"
      >
        Statistics Canada, Monthly average retail prices for selected products
      </a>
      {month ? `, ${month}` : ""}. This does not constitute an endorsement by
      Statistics Canada of this product.{" "}
      <a href="https://www.statcan.gc.ca/en/terms-conditions/open-licence">
        Statistics Canada Open Licence
      </a>
      .
    </p>
  );
}
export default function BenchmarkDetail({
  benchmark: b,
}: {
  benchmark: Benchmark | null | undefined;
}) {
  const basis = b ? benchmarkBasis(b) : { factor: 1, label: "" };
  const extras = benchmarkExtras(b ?? null);
  const history = [...extras.history].reverse();
  return (
    <section
      className="panel benchmark-detail"
      aria-labelledby="benchmark-heading"
    >
      <h2 id="benchmark-heading">Compared to Statistics Canada</h2>
      <p className="fineprint">
        Automatic comparison using the product and quantity evidence below.
      </p>
      {!b ? (
        <p>
          Comparisons are unavailable or awaiting matching. Open{" "}
          <Link href="/data?tab=sources#sources">Sources & tools</Link> in
          Flyers & analysis to update monthly averages or rebuild comparisons.
        </p>
      ) : (
        <>
          <p>
            <strong>{STATUS_LABELS[b.status]}</strong>
            {b.product_name ? ` · ${b.product_name}` : ""}
          </p>
          <p>{b.reason}</p>
          {b.product_id ? (
            <dl className="facts">
              <dt>Why this benchmark</dt>
              <dd>{b.explanation}</dd>
              <dt>Mapping type</dt>
              <dd>
                {matchKind(b) === "exact" ? "Exact" : "Approximate"}{" "}
                product-to-benchmark mapping (suggested)
              </dd>
              <dt>Match evidence (inferred)</dt>
              <dd>
                {b.method.replaceAll("_", " ")} · {b.confidence} confidence ·
                score {b.score.toFixed(2)} · tokens:{" "}
                {b.tokens.join(", ") || "curated mapping"}
              </dd>
              <dt>Flyer unit price (calculated)</dt>
              <dd>
                {b.flyer_price == null
                  ? "Unavailable"
                  : displayedPrice(b.flyer_price, basis)}{" "}
                {b.basis
                  ? `Basis: ${b.basis}; converted to the StatCan basis: ${basis.label}`
                  : ""}
              </dd>
              <dt>Benchmark (calculated)</dt>
              <dd>
                {b.benchmark_price == null
                  ? "Unavailable"
                  : displayedPrice(b.benchmark_price, basis)}
              </dd>
              <dt>Difference (calculated)</dt>
              <dd>
                {b.percent_difference == null
                  ? "Not comparable"
                  : `${Math.abs(b.percent_difference).toFixed(1)}% ${b.percent_difference < 0 ? "below" : "above"} average (${displayedPrice(Math.abs(b.difference ?? 0), basis)})`}
              </dd>
              <dt>Geography and month</dt>
              <dd>
                {b.geography ?? "No usable observation"} ·{" "}
                {b.reference_month ?? "No month"}
                {b.fallback
                  ? ` · national fallback for ${b.requested_scope}`
                  : ""}
              </dd>
              <dt>Conditions and quality</dt>
              <dd>
                {[
                  b.conditional
                    ? "Conditional offer; check the flyer terms."
                    : "No conditions detected in stored text; image-only terms are not captured.",
                  b.stale
                    ? "Benchmark is older than the configured freshness threshold."
                    : "",
                  ...b.quality_flags.map((v) => `StatCan flag: ${v}`),
                ]
                  .filter(Boolean)
                  .join(" ")}
              </dd>
            </dl>
          ) : null}
        </>
      )}
      <p className="fineprint">
        StatCan averages include sales and promotions; this flyer offer may have
        different sizes or conditions.
      </p>
      {history.length ? (
        <ReferenceTrend
          history={history}
          basis={basis}
          flyerPrice={b?.flyer_price ?? null}
        />
      ) : null}
      {extras.geographies.length ? (
        <details>
          <summary className="disclosure-trigger">
            <DisclosureTitle>Other available geographies</DisclosureTitle>
          </summary>
          <ul>
            {extras.geographies.map((g) => (
              <li key={g.name}>
                {g.name}:{" "}
                {g.value == null
                  ? "unavailable"
                  : displayedPrice(g.value, basis)}{" "}
                · {g.month}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <StatCanAttribution month={b?.reference_month} />
    </section>
  );
}
