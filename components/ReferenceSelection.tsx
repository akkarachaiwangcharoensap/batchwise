import type { BenchmarkLookup, BenchmarkProduct } from "@/lib/types";
import { seriesBasis } from "@/lib/benchmark-display";
import { referenceMonth } from "@/lib/reference-geography";

export default function ReferenceSelection({
  product,
  observation,
  loading,
  kind,
}: {
  product: BenchmarkProduct | null;
  observation: BenchmarkLookup["observation"] | undefined;
  loading: boolean;
  kind: "exact" | "approximate";
}) {
  const basis = product
    ? seriesBasis(
        product.canonical_unit,
        product.unit_quantity,
        product.source_unit,
      )
    : null;
  return (
    <div
      className="reference-selection"
      aria-label="Selected Statistics Canada reference"
      aria-busy={loading}
    >
      <p className="eyebrow">Statistics Canada · Monthly average</p>
      <h3>
        {loading
          ? "Loading reference…"
          : (product?.original_label ?? "No reference selected")}
      </h3>
      {product && !loading ? (
        <>
          <dl>
            <div>
              <dt>Published unit</dt>
              <dd>{basis?.label ?? product.source_unit ?? "Not specified"}</dd>
            </div>
            <div>
              <dt>Geography</dt>
              <dd>
                {observation?.geography ?? "No published value for this area"}
              </dd>
            </div>
            <div>
              <dt>Reference month</dt>
              <dd>
                {observation
                  ? referenceMonth(observation.ref_month)
                  : "Unavailable"}
              </dd>
            </div>
            <div>
              <dt>Monthly average</dt>
              <dd>
                {observation
                  ? `$${observation.value.toFixed(2)}`
                  : "Unavailable"}
              </dd>
            </div>
          </dl>
          <p className="fineprint">
            {kind === "exact"
              ? "Exact product relationship"
              : "Approximate category relationship"}{" "}
            · Includes sales and promotions.
          </p>
        </>
      ) : !loading ? (
        <p>Choose a published product to compare with this flyer item.</p>
      ) : null}
    </div>
  );
}
