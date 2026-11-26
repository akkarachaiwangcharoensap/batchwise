import { benchmarkBasis, matchKind } from "@/lib/benchmark-display";
import { money } from "@/lib/format";
import type { Benchmark } from "@/lib/types";
import Icon from "./ui/Icon";
import PriceComparisonBars from "./PriceComparisonBars";

const validPrice = (price: number | null) =>
  price != null && Number.isFinite(price) && price >= 0 ? price : null;
const priceAmount = (price: number | null, factor: number) =>
  validPrice(price) == null ? "Unavailable" : money(price! * factor);

/** Full-width, zero-based bars share one scale and the displayed comparison unit. */
function BadgePriceBars({ benchmark: b }: { benchmark: Benchmark }) {
  const prices = [validPrice(b.flyer_price), validPrice(b.benchmark_price)];
  const maximum = Math.max(...prices.map((price) => price ?? 0));
  const basis = benchmarkBasis(b);
  return (
    <span className="benchmark-badge__chart">
      {prices.map((price, index) => (
        <span
          key={index}
          className="benchmark-badge__bar"
          data-price={index === 0 ? "flyer" : "reference"}
        >
          <span>
            {index === 0
              ? "Flyer"
              : b.source === "custom"
                ? "Custom"
                : "Average"}
          </span>
          <strong>{priceAmount(price, basis.factor)}</strong>
          {price != null && (
            <span className="benchmark-badge__track" aria-hidden="true">
              <span
                style={{
                  width: `${maximum > 0 ? (price / maximum) * 100 : 0}%`,
                }}
              />
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

export default function BenchmarkBadge({
  benchmark: b,
}: {
  benchmark: Benchmark | null | undefined;
}) {
  const pending =
    b?.method === "analysis_custom_fallback" &&
    b.percent_difference == null &&
    !!b.product_name;
  if (
    !b ||
    (!pending &&
      (b.percent_difference == null ||
        !Number.isFinite(b.percent_difference) ||
        (!b.reference_month && b.source !== "custom")))
  )
    return null;

  const basis = benchmarkBasis(b);
  const difference = b.percent_difference ?? 0;
  const magnitude = Math.abs(difference);
  const percent =
    magnitude > 0 && magnitude < 0.1
      ? "<0.1"
      : magnitude.toFixed(magnitude > 0 && magnitude < 1 ? 1 : 0);
  const direction =
    difference === 0 ? "same" : difference < 0 ? "below" : "above";
  const arrow = difference === 0 ? "=" : difference < 0 ? "↘" : "↗";
  const source = b.source === "custom" ? "Custom estimate" : "StatCan avg";
  const approximate = matchKind(b) === "approximate";
  const caution =
    b.confidence !== "high" || approximate || !!b.price_assumption;
  const warnings = [
    ...(b.price_assumption
      ? [{ key: "assumed", label: "Assumed price", icon: "info" as const }]
      : []),
    ...(approximate
      ? [{ key: "approximate", label: "Approx. match", icon: "info" as const }]
      : b.confidence !== "high"
        ? [{ key: "confidence", label: "Check match", icon: "info" as const }]
        : []),
    ...(b.stale
      ? [{ key: "older", label: "Older data", icon: "calendar" as const }]
      : []),
    ...(b.conditional
      ? [{ key: "terms", label: "Check terms", icon: "info" as const }]
      : []),
    ...(b.fallback
      ? [
          {
            key: "fallback",
            label: "Region fallback",
            icon: "location" as const,
          },
        ]
      : []),
  ];
  return (
    <details
      className={`benchmark-badge benchmark-badge--visual${pending || caution ? " benchmark-badge--guess" : ""}${pending ? " benchmark-badge--pending" : b.status === "above_benchmark" ? " benchmark-badge--above" : b.status === "near_benchmark" ? " benchmark-badge--near" : ""}`}
    >
      <summary
        aria-label={`${pending ? "Check details" : `${percent}% ${direction}`} · ${source}${pending ? "" : ` · ${basis.label}`} · ${b.product_name || "reference"}${warnings.length ? ` · ${warnings.map((warning) => warning.label).join(", ")}` : ""}${pending ? "" : ` · Flyer ${priceAmount(b.flyer_price, basis.factor)}, ${source} ${priceAmount(b.benchmark_price, basis.factor)}`} · Comparison details`}
      >
        <span className="benchmark-badge__heading">
          <span className="benchmark-badge__score">
            <strong>
              {pending ? (
                "Check details"
              ) : (
                <>
                  <span aria-hidden="true">{arrow} </span>
                  {percent}% <span>{direction}</span>
                </>
              )}
            </strong>
            <span className="benchmark-badge__source">
              {source}
              {!pending && <> · {basis.label} · calculated</>}
            </span>
          </span>
          <Icon
            name="chevronDown"
            size="sm"
            className="benchmark-badge__toggle"
          />
        </span>
        {!pending && <BadgePriceBars benchmark={b} />}
        <span
          className="benchmark-badge__product"
          title={b.product_name || undefined}
        >
          {b.product_name || "Reference comparison"}
        </span>
        {warnings.length > 0 && (
          <span className="benchmark-badge__warnings">
            {warnings.map((warning) => (
              <span key={warning.key}>
                {warning.icon === "info" ? (
                  <svg
                    className="benchmark-badge__warning-art"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="m8 2 6 11H2L8 2Z"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M8 6v3m0 2v.1"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                ) : (
                  <Icon name={warning.icon} size="sm" />
                )}
                {warning.label}
              </span>
            ))}
          </span>
        )}
      </summary>
      <div className="benchmark-badge__details" tabIndex={0}>
        <dl className="benchmark-badge__facts">
          <div>
            <dt>Reference</dt>
            <dd>{b.product_name || "Not recorded"}</dd>
          </div>
          <div>
            <dt>Region</dt>
            <dd>
              {b.geography || "Not specified"}
              {b.fallback ? " (fallback)" : ""}
            </dd>
          </div>
          <div>
            <dt>
              {b.source === "custom" ? "Reference date" : "Reference month"}
            </dt>
            <dd>{b.reference_month || "Not recorded"}</dd>
          </div>
          <div>
            <dt>Match</dt>
            <dd>
              {b.confidence === "none"
                ? "Confidence unavailable"
                : `${b.confidence} confidence`}{" "}
              · {approximate ? "approximate product" : "exact product"}
            </dd>
          </div>
        </dl>
        {pending ? (
          <p>Confirm the flyer price and quantity to compare.</p>
        ) : (
          <PriceComparisonBars
            compact
            flyer={b.flyer_price}
            reference={b.benchmark_price}
            basis={basis}
            referenceLabel={
              b.source === "custom" ? "Custom estimate" : "StatCan average"
            }
          />
        )}
        {b.price_assumption && (
          <p className="benchmark-badge__assumption">{b.price_assumption}</p>
        )}
        {b.reference_note && <p>{b.reference_note}</p>}
        {b.stale && <p>Uses an older reference observation.</p>}
        {b.conditional && (
          <p>Check membership, multi-buy or other flyer terms.</p>
        )}
        {b.source === "custom" ? (
          <p>Custom reference · approximate and not independently verified.</p>
        ) : (
          <p className="benchmark-badge__attribution">
            Adapted from{" "}
            <a
              href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501"
              target="_blank"
              rel="noreferrer"
            >
              Statistics Canada
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Averages include sales and promotions. Not endorsed by Statistics
            Canada.{" "}
            <a href="https://www.statcan.gc.ca/en/terms-conditions/open-licence">
              Open Licence
            </a>
            .
          </p>
        )}
      </div>
    </details>
  );
}
