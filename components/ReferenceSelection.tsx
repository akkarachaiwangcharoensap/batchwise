import type { BenchmarkLookup, BenchmarkProduct } from "@/lib/types";
import { seriesBasis } from "@/lib/benchmark-display";
import { referenceMonth } from "@/lib/reference-geography";
import type { CustomReference } from "@/lib/custom-references";

export default function ReferenceSelection({
  product,
  observation,
  loading,
  kind,
  custom = false,
  customReference,
}: {
  product: BenchmarkProduct | null;
  observation: BenchmarkLookup["observation"] | undefined;
  loading: boolean;
  kind: "exact" | "approximate";
  custom?: boolean;
  customReference?: CustomReference;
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
      aria-label={
        custom
          ? "Selected custom reference"
          : "Selected Statistics Canada reference"
      }
      aria-busy={loading}
    >
      <p className="eyebrow">
        {custom
          ? "Custom · Your estimate"
          : "Statistics Canada · Monthly average"}
      </p>
      <h3>
        {loading
          ? "Loading reference…"
          : (product?.original_label ?? "No reference selected")}
      </h3>
      {product && !loading ? (
        <>
          <dl>
            <div>
              <dt>{custom ? "Reference unit" : "Published unit"}</dt>
              <dd>{basis?.label ?? product.source_unit ?? "Not specified"}</dd>
            </div>
            <div>
              <dt>{custom ? "Area" : "Geography"}</dt>
              <dd>
                {observation?.geography ?? "No published value for this area"}
              </dd>
            </div>
            <div>
              <dt>{custom ? "Reference date" : "Reference month"}</dt>
              <dd>
                {custom
                  ? customReference?.date || "Not specified"
                  : observation
                    ? referenceMonth(observation.ref_month)
                    : "Unavailable"}
              </dd>
            </div>
            <div>
              <dt>{custom ? "Your average price (CAD)" : "Monthly average"}</dt>
              <dd>
                {observation
                  ? `$${observation.value.toFixed(2)}`
                  : "Unavailable"}
              </dd>
            </div>
          </dl>
          <p className="fineprint">
            {custom ? (
              "Approximate personal estimate · Not independently verified"
            ) : (
              <>
                {kind === "exact"
                  ? "Exact product relationship"
                  : "Approximate category relationship"}{" "}
                · Includes sales and promotions.
              </>
            )}
          </p>
          {customReference?.notes ? (
            <p>Source notes: {customReference.notes}</p>
          ) : null}
        </>
      ) : !loading ? (
        <p>
          {custom
            ? "Choose another custom reference or a Statistics Canada product."
            : "Choose a published product to compare with this flyer item."}
        </p>
      ) : null}
    </div>
  );
}
