import type { FlyerItem } from "@/lib/types";
import {
  proposalText,
  referenceOutcome,
} from "@/lib/item-analysis-presentation";
import { money } from "@/lib/format";
import CategoryLabel from "./CategoryLabel";
import LocalDate from "./LocalDate";

/** Original values and diagnostic text stay available without filling the summary. */
export default function ItemAnalysisEvidence({
  item,
  previous = false,
}: {
  item: FlyerItem;
  previous?: boolean;
}) {
  const proposal = item.provenance?.proposal;
  if (!proposal) return null;
  const evidence = proposal.evidence;
  const model = evidence?.model_fields ?? proposal.fields;
  const originalConditions = Array.isArray(evidence?.model_fields?.conditions)
    ? evidence.model_fields.conditions.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  const retained = Array.isArray(proposal.fields.conditions)
    ? proposal.fields.conditions
    : [];
  const reported = [...new Set(originalConditions)];
  const notes = [
    ...new Set([...proposal.issues, ...(proposal.application?.review ?? [])]),
  ];
  const reference = referenceOutcome(proposal);
  return (
    <details className="quiet-details item-ai-evidence">
      <summary>
        {previous ? "Previous saved suggestions" : "Suggested details"}
      </summary>
      <p className="fineprint">
        AI suggestions can be wrong. See Overview for the current saved offer.
        {proposal.extracted_at && (
          <>
            {" "}
            Extracted{" "}
            <LocalDate
              iso={proposal.extracted_at}
              year
              timeZone="America/Toronto"
            />
            .
          </>
        )}
      </p>
      <dl className="item-ai-fields">
        <div>
          <dt>
            {proposal.clarification
              ? "Product name after clarification"
              : "Extracted product name"}
          </dt>
          <dd>{proposalText(proposal, "product")}</dd>
        </div>
        <div>
          <dt>
            {proposal.clarification
              ? "Price after clarification"
              : "Extracted price text"}
          </dt>
          <dd>{proposalText(proposal, "price_text")}</dd>
        </div>
        <div>
          <dt>
            {proposal.clarification
              ? "Quantity or pricing unit after clarification"
              : "Extracted quantity text"}
          </dt>
          <dd>{proposalText(proposal, "quantity_text")}</dd>
        </div>
        <div>
          <dt>AI category suggestion</dt>
          <dd>
            {typeof proposal.fields.category === "string" ? (
              <CategoryLabel category={proposal.fields.category} />
            ) : (
              "Not recorded"
            )}
          </dd>
        </div>
      </dl>
      {proposal.clarification && (
        <details className="quiet-details item-ai-evidence-section">
          <summary>User clarification</summary>
          <p className="fineprint">
            User input was supplied for this attempt. It is separate from
            verified flyer evidence.
          </p>
          <p className="whitespace-pre-line">
            {proposal.clarification.text ||
              "Saved manual product corrections were supplied."}
          </p>
        </details>
      )}
      <details className="quiet-details item-ai-evidence-section">
        <summary>Flyer evidence &amp; OCR</summary>
        <dl className="item-ai-fields">
          <div>
            <dt>
              {evidence?.verified_title
                ? "Verified source title"
                : "Stored flyer title"}
            </dt>
            <dd>{evidence?.verified_title || item.name}</dd>
          </div>
          {evidence?.verified_description && (
            <div>
              <dt>Verified flyer description</dt>
              <dd>{evidence.verified_description}</dd>
            </div>
          )}
          <div>
            <dt>
              {evidence?.verified_price
                ? "Verified offer price"
                : "Stored flyer price"}
            </dt>
            <dd>
              {evidence?.verified_price
                ? `$${evidence.verified_price.replace(/^\$/, "")}`
                : item.source_price != null
                  ? money(item.source_price)
                  : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt>Recorded quantity basis</dt>
            <dd>{item.calc_basis || "No recorded size"}</dd>
          </div>
        </dl>
        {!!proposal.field_origins && (
          <ul aria-label="Evidence corrections" className="item-ai-raw-notes">
            {Object.entries(proposal.field_origins)
              .filter(([field]) => field !== "conditions" || !reported.length)
              .map(([field, reason]) => (
                <li key={field}>{reason}</li>
              ))}
          </ul>
        )}
        {evidence?.ocr_excerpt ? (
          <details className="quiet-details">
            <summary>Show OCR excerpt</summary>
            <pre className="item-ai-ocr">{evidence.ocr_excerpt}</pre>
          </details>
        ) : (
          <p className="fineprint">
            No OCR excerpt was recorded for this result.
          </p>
        )}
      </details>
      <details className="quiet-details item-ai-evidence-section">
        <summary>Original AI output</summary>
        <dl className="item-ai-fields">
          {[
            { label: "Original model title", value: model?.product },
            { label: "Price read by AI", value: model?.price_text },
            { label: "Quantity read by AI", value: model?.quantity_text },
            {
              label: "Category suggested by AI",
              value: model?.category,
              category: true,
            },
          ].map(({ label, value, category }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {typeof value === "string" && value ? (
                  category ? (
                    <CategoryLabel category={value} />
                  ) : (
                    value
                  )
                ) : (
                  "No value returned"
                )}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      <details className="quiet-details item-ai-evidence-section">
        <summary>Purchase conditions ({retained.length})</summary>
        <p className="fineprint">
          {retained.length
            ? `${retained.length} purchase ${retained.length === 1 ? "condition" : "conditions"} reported.`
            : "No purchase conditions found in the captured text."}
        </p>
        {retained.length > 0 && !reported.length && (
          <ul className="item-ai-raw-notes">
            {retained.map((term, index) => (
              <li key={index}>{String(term)}</li>
            ))}
          </ul>
        )}
        {reported.length > 0 && (
          <ul className="item-ai-raw-notes">
            {reported.map((term) => {
              const count = originalConditions.filter(
                (value) => value === term,
              ).length;
              return (
                <li key={term}>
                  “{term}” ·{" "}
                  {count === 1 ? "reported once" : `reported ${count} times`} ·{" "}
                  {retained.includes(term)
                    ? "retained once"
                    : /^(?:valid(?:e)?|valable|en vigueur)\b/i.test(term)
                      ? "excluded as a validity date"
                      : "excluded during validation"}
                </li>
              );
            })}
          </ul>
        )}
        <p className="fineprint">
          {evidence?.conditions_complete
            ? "Purchase-condition coverage was recorded for this capture."
            : "Check the original flyer for any other conditions."}
        </p>
      </details>
      <details className="quiet-details item-ai-evidence-section">
        <summary>Reference decision</summary>
        <dl className="item-ai-fields">
          <div>
            <dt>Reference candidate</dt>
            <dd>
              {proposal.reference?.series ||
                proposal.reference?.family ||
                "None recorded"}
            </dd>
          </div>
          <div>
            <dt>Final reference check</dt>
            <dd>{reference.label}</dd>
          </div>
        </dl>
        <p className="fineprint">{reference.detail}</p>
        {proposal.application?.reference_status === "review" && (
          <p className="fineprint">
            The final flyer and catalog checks could not verify a reference
            series.
          </p>
        )}
      </details>
      {notes.length > 0 && (
        <details className="quiet-details item-ai-evidence-section">
          <summary>All review notes ({notes.length})</summary>
          <ul className="item-ai-raw-notes">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      )}
      {!!proposal.application?.confirmed?.length && (
        <p className="fineprint">
          Matched the recorded flyer details for{" "}
          {proposal.application.confirmed.join(", ")}.
        </p>
      )}
    </details>
  );
}
