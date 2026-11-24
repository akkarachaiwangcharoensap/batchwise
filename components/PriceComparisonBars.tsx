import { money } from "@/lib/format";
import type { PriceBasis } from "@/lib/benchmark-display";

/** Both zero-based bars share the same unit and maximum. Missing is never zero. */
export default function PriceComparisonBars({
  flyer,
  reference,
  basis,
  flyerLabel = "Flyer",
  referenceLabel = "StatCan average",
  offer,
  offerPrice,
  compact = false,
}: {
  flyer: number | null;
  reference: number | null;
  basis: PriceBasis;
  flyerLabel?: string;
  referenceLabel?: string;
  offer?: string;
  offerPrice?: number | null;
  compact?: boolean;
}) {
  const valid = (value: number | null) =>
    value != null && Number.isFinite(value) && value >= 0 ? value : null;
  const prices = [valid(flyer), valid(reference)];
  const maximum = Math.max(...prices.map((value) => value ?? 0));
  const percent =
    prices[0] != null && prices[1] != null && prices[1] > 0
      ? ((prices[0] - prices[1]) / prices[1]) * 100
      : null;
  const state =
    percent == null
      ? "unknown"
      : Math.abs(percent) <= 3
        ? "near"
        : percent > 0
          ? "above"
          : "below";
  return (
    <figure
      className={`price-comparison${compact ? " price-comparison--compact" : ""}`}
      data-state={state}
      aria-label="Price comparison"
    >
      <figcaption>
        Comparison unit: <strong>{basis.label.replace(/^per /, "")}</strong>{" "}
        <span>· calculated</span>
      </figcaption>
      <dl
        className={
          compact ? "comparison-bars" : "reference-quote comparison-bars"
        }
      >
        {prices.map((price, index) => (
          <div
            key={index}
            className={
              index === 0
                ? "comparison-bar--flyer"
                : "comparison-bar--reference"
            }
          >
            <dt>{index === 0 ? flyerLabel : referenceLabel}</dt>
            <dd>
              {price == null
                ? index === 0 && offerPrice != null
                  ? money(offerPrice)
                  : "Unavailable"
                : money(price * basis.factor)}
            </dd>
            {price != null && (
              <dd className="comparison-bar__track" aria-hidden="true">
                <span
                  style={{
                    width: `${price == null || maximum === 0 ? 0 : (price / maximum) * 100}%`,
                  }}
                />
              </dd>
            )}
            {index === 0 && price == null && offerPrice != null && (
              <dd className="reference-quote-basis">
                Offer total · not comparable
              </dd>
            )}
            {index === 0 && offer && (
              <dd className="reference-quote-basis">{offer}</dd>
            )}
          </div>
        ))}
      </dl>
    </figure>
  );
}
