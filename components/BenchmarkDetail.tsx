import { benchmarkExtras, STATUS_LABELS } from "@/lib/benchmark";
import type { Benchmark } from "@/lib/types";
const UNITS: Record<string, string> = {
  per_100g: "per 100 g",
  per_100ml: "per 100 mL",
  per_each: "each",
};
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
  const extras = benchmarkExtras(b ?? null);
  const history = [...extras.history].reverse();
  const valid = history.flatMap((p) => (p.value == null ? [] : [p.value]));
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const monthIndex = (month: string) =>
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  const first = history[0] ? monthIndex(history[0].month) : 0;
  const last = history.length
    ? monthIndex(history[history.length - 1].month)
    : first;
  const paths: string[][] = [];
  let previous = -100;
  for (const point of history) {
    const month = monthIndex(point.month);
    if (point.value == null) {
      previous = -100;
      continue;
    }
    if (month !== previous + 1) paths.push([]);
    const x = 15 + ((month - first) / Math.max(1, last - first)) * 570;
    const y = 125 - ((point.value - min) / Math.max(0.001, max - min)) * 100;
    paths[paths.length - 1].push(`${x},${y}`);
    previous = month;
  }
  return (
    <section
      className="panel benchmark-detail"
      aria-labelledby="benchmark-heading"
    >
      <h2 id="benchmark-heading">Compared to Statistics Canada</h2>
      {!b ? (
        <p>
          Benchmarks are unavailable or awaiting matching. Open Data on the
          browse page to check or refresh them.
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
                  : `$${b.flyer_price.toFixed(4)} ${UNITS[b.unit ?? ""] ?? ""}`}{" "}
                {b.basis ? `— ${b.basis}` : ""}
              </dd>
              <dt>Benchmark (calculated)</dt>
              <dd>
                {b.benchmark_price == null
                  ? "Unavailable"
                  : `$${b.benchmark_price.toFixed(4)} ${UNITS[b.unit ?? ""] ?? ""}`}
              </dd>
              <dt>Difference (calculated)</dt>
              <dd>
                {b.percent_difference == null
                  ? "Not comparable"
                  : `${Math.abs(b.percent_difference).toFixed(1)}% ${b.percent_difference < 0 ? "below" : "above"} average ($${Math.abs(b.difference ?? 0).toFixed(4)} ${UNITS[b.unit ?? ""] ?? ""})`}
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
        <div className="benchmark-history">
          <h3>Recent benchmark prices</h3>
          <svg
            viewBox="0 0 600 150"
            role="img"
            aria-label="Monthly benchmark price history; exact values follow in a table. Missing months appear as gaps."
          >
            {paths.map((points, i) => (
              <g key={i}>
                {points.length > 1 ? (
                  <polyline
                    points={points.join(" ")}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  />
                ) : null}
                {points.map((point) => (
                  <circle
                    key={point}
                    cx={point.split(",")[0]}
                    cy={point.split(",")[1]}
                    r="3"
                    fill="currentColor"
                  />
                ))}
              </g>
            ))}
          </svg>
          <details>
            <summary>Monthly values</summary>
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Calculated unit price</th>
                  <th>Source flags</th>
                </tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.month}>
                    <td>{p.month}</td>
                    <td>
                      {p.value == null
                        ? "Unavailable"
                        : `$${p.value.toFixed(4)} ${UNITS[p.unit] ?? p.unit}`}
                    </td>
                    <td>{p.flags || "None"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <p className="fineprint">
            Product composition can change between months; this chart is not a
            measure of pure price inflation.
          </p>
        </div>
      ) : null}
      {extras.geographies.length ? (
        <details>
          <summary>Other available geographies</summary>
          <ul>
            {extras.geographies.map((g) => (
              <li key={g.name}>
                {g.name}:{" "}
                {g.value == null ? "unavailable" : `$${g.value.toFixed(4)}`}{" "}
                {UNITS[b?.unit ?? ""] ?? ""} · {g.month}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <StatCanAttribution month={b?.reference_month} />
    </section>
  );
}
