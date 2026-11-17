"use client";

import { useState } from "react";
import type { ItemProvenance } from "@/lib/types";
import LocalDate from "./LocalDate";
import { categoryLabel } from "@/lib/categories";

const stages: Record<string, string> = {
  capture: "Original offer page",
  ocr: "OCR text",
  llm: "Classification and extraction",
  validation: "Extraction and evidence checks",
  cancelled: "Analysis",
  paused: "Analysis",
  selection: "Product-offer eligibility",
  price: "Price",
  category: "Category",
};
const outcomes: Record<string, string> = {
  running: "Started",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
  paused: "Paused",
  skipped: "Skipped",
};
export default function ItemExtractionHistory({
  provenance,
}: {
  provenance?: ItemProvenance;
}) {
  const [limit, setLimit] = useState(30);
  const history = provenance?.history ?? [];
  const automatic = provenance?.automatic;
  const proposal = provenance?.proposal;
  return (
    <section
      id="extraction-history"
      className="extraction-history"
      aria-labelledby="extraction-history-title"
    >
      <h2 id="extraction-history-title">
        Data origin &amp; extraction history
      </h2>
      <p className="extraction-warning">
        Automatic classification and OCR/LLM extraction can be inaccurate or
        wrong. Verify the original flyer’s product, price, size and purchase
        conditions before using a result.
      </p>
      <p>
        {provenance?.manual_fields.length
          ? `Manual corrections: ${provenance.manual_fields.join(" and ")}. `
          : "Displayed values come from the imported flyer data and existing category rules. "}
        OCR/LLM results are review-required proposals and are not applied to the
        displayed price, category or comparison reference.
      </p>
      <p className="fineprint">
        Origin labels: gray for source data, blue for rule classification,
        purple for OCR/LLM, amber for manual corrections.
      </p>
      {automatic ? (
        <p role="status">
          Latest automatic attempt:{" "}
          {automatic.status === "extracted"
            ? "Extraction succeeded; evidence checks passed, human review still required"
            : automatic.status === "needs_review"
              ? "Extraction succeeded with validation issues; review required"
              : automatic.status === "skipped"
                ? "Skipped promotional text, a flyer annotation or an unsupported item link; OCR was not run"
                : automatic.status === "failed"
                  ? "Extraction failed"
                  : automatic.status === "cancelled"
                    ? "Analysis stopped before this attempt finished"
                    : automatic.status === "pending"
                      ? "Extraction is not finished; no completed result from this attempt"
                      : "Analysis in progress"}
          . Updated{" "}
          <LocalDate
            iso={automatic.updated_at}
            year
            timeZone="America/Toronto"
          />
          .
        </p>
      ) : (
        <p>No current OCR/LLM result is recorded for this source offer.</p>
      )}
      {proposal && (
        <details className="quiet-details">
          <summary>View extracted proposal</summary>
          {proposal.extracted_at && (
            <p>
              Extracted{" "}
              <LocalDate
                iso={proposal.extracted_at}
                year
                timeZone="America/Toronto"
              />
              . Not applied automatically.
            </p>
          )}
          <dl>
            {[
              "product",
              "category",
              "quantity_text",
              "price_text",
              "conditions",
            ].map((key) => (
              <div key={key}>
                <dt>
                  {
                    {
                      product: "Product",
                      category: "Category",
                      quantity_text: "Size / quantity",
                      price_text: "Price",
                      conditions: "Purchase conditions",
                    }[key]
                  }
                </dt>
                <dd>
                  {key === "category" &&
                  typeof proposal.fields[key] === "string"
                    ? categoryLabel(proposal.fields[key])
                    : Array.isArray(proposal.fields[key])
                      ? proposal.fields[key].join("; ") || "None detected"
                      : String(proposal.fields[key] ?? "Not detected")}
                </dd>
              </div>
            ))}
          </dl>
          {proposal.issues.length ? (
            <>
              <p>Validation issues</p>
              <ul>
                {proposal.issues.map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              Evidence checks passed. Category accuracy has not been
              independently verified.
            </p>
          )}
        </details>
      )}
      <details className="quiet-details" open={history.length > 0}>
        <summary>Item activity ({history.length})</summary>
        {history.length ? (
          <ol
            className="item-extraction-events"
            aria-label="Item extraction and manual edit history"
          >
            {history.slice(0, limit).map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <time dateTime={event.at}>
                  {new Date(event.at).toLocaleString("en-CA", {
                    timeZone: "America/Toronto",
                    dateStyle: "medium",
                    timeStyle: "medium",
                  })}
                </time>
                <span>
                  {event.method === "manual"
                    ? "Manual"
                    : event.stage === "selection"
                      ? "Automatic selection"
                      : "OCR/LLM"}{" "}
                  · {stages[event.stage] ?? event.stage} ·{" "}
                  {outcomes[event.outcome] ?? event.outcome}
                </span>
                {event.message && <span>{event.message}</span>}
              </li>
            ))}
          </ol>
        ) : (
          <p>
            No saved extraction or manual-edit timestamps are available yet.
            Existing source/rule classifications have no recorded classification
            time.
          </p>
        )}
        {limit < history.length && (
          <button className="link-btn" onClick={() => setLimit((n) => n + 30)}>
            Show older activity
          </button>
        )}
      </details>
    </section>
  );
}
