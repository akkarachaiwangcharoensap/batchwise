"use client";

import { useRef } from "react";
import type { FlyerItem, Job } from "@/lib/types";
import {
  analysisStages,
  hasNewerAttempt,
  needsAnalysisReview,
  proposalText,
  referenceOutcome,
  reviewAreas,
} from "@/lib/item-analysis-presentation";
import Icon from "./ui/Icon";
import CategoryLabel from "./CategoryLabel";
import LocalDate from "./LocalDate";
import Button from "./ui/Button";

export function ItemAnalysisStages({
  item,
  job,
  replacement,
}: {
  item: FlyerItem;
  job?: Job | null;
  replacement?: { status: string };
}) {
  return (
    <div className="item-analysis-stages">
      <h3>Analysis stages</h3>
      <ol aria-label="Analysis stages">
        {analysisStages(
          item.provenance,
          job,
          item.benchmark?.method === "personal_override" &&
            item.benchmark.product_id
            ? { status: "updated" }
            : replacement,
        ).map((step) => (
          <li key={step.stage} data-state={step.state}>
            <span className="item-analysis-stage-icon">
              <Icon
                name={
                  step.state === "done"
                    ? "check"
                    : step.state === "review"
                      ? "info"
                      : step.icon
                }
              />
            </span>
            <strong>{step.title}</strong>
            <span className="item-analysis-state">{step.label}</span>
          </li>
        ))}
      </ol>
      <p className="fineprint">
        Recorded steps show progress, not accuracy scores.
      </p>
    </div>
  );
}

export default function ItemAnalysisSummary({
  item,
  job,
  replacement,
}: {
  item: FlyerItem;
  job?: Job | null;
  replacement?: { status: string };
}) {
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const automatic = item.provenance?.automatic;
  const proposal = item.provenance?.proposal;
  const clarified = !!proposal?.clarification;
  const running =
    (!!job && ["queued", "running"].includes(job.status)) ||
    automatic?.status === "running";
  const areas = reviewAreas(proposal);
  const reviewCount = areas.length || automatic?.issues_count || 0;
  const hasResult =
    !hasNewerAttempt(item.provenance, job) &&
    !!proposal &&
    ["extracted", "needs_review"].includes(automatic?.status ?? "");
  const review = needsAnalysisReview(item.provenance);
  const failed = automatic?.status === "failed" || job?.status === "failed";
  const stopped =
    automatic?.status === "cancelled" || job?.status === "cancelled";
  const outcome = running
    ? "Analysis in progress"
    : hasResult
      ? review
        ? "Needs your review"
        : clarified
          ? "Details clarified"
          : "Evidence checks passed"
      : failed
        ? "Analysis couldn’t finish"
        : stopped
          ? "Analysis stopped"
          : automatic?.status === "skipped"
            ? "Offer skipped"
            : automatic?.status === "pending"
              ? "Unfinished analysis"
              : "Ready to analyze";
  const state = running
    ? "working"
    : hasResult
      ? review
        ? "review"
        : "done"
      : failed || stopped
        ? "stopped"
        : "waiting";
  const selectedReference =
    item.benchmark?.method === "personal_override" && item.benchmark.product_id
      ? item.benchmark
      : null;
  const reference = selectedReference
    ? {
        state: "done" as const,
        label: "Reference selected",
        detail:
          selectedReference.source === "custom"
            ? "Saved custom estimate."
            : "Saved Statistics Canada selection.",
      }
    : referenceOutcome(proposal, replacement);
  return (
    <div className="item-ai-summary">
      <div className="item-ai-outcome" data-state={state}>
        <span className="item-ai-outcome-icon">
          <Icon name={state === "done" ? "check" : "info"} size="lg" />
        </span>
        <div role="status">
          <strong>{outcome}</strong>
          <span>
            {running
              ? "You can keep browsing while this offer is checked."
              : hasResult
                ? review
                  ? `${reviewCount || "Some"} ${reviewCount === 1 ? "area" : "areas"} to review.`
                  : clarified
                    ? "Your clarification resolved the recorded detail checks."
                    : "Extracted details met the recorded evidence checks."
                : failed
                  ? "Saved work is kept. Try Resume or analyze again."
                  : stopped
                    ? "Completed work is kept. Resume when you’re ready."
                    : "Check this offer’s details and possible price reference."}
          </span>
        </div>
        {state === "review" && (
          <Button
            type="button"
            className="item-ai-review-button"
            onClick={() => {
              reviewHeading.current?.focus({ preventScroll: true });
              reviewHeading.current?.scrollIntoView({ block: "start" });
            }}
          >
            Review item
          </Button>
        )}
        {automatic?.updated_at && !running && (
          <span className="item-ai-updated">
            Updated{" "}
            <LocalDate
              iso={automatic.updated_at}
              year
              timeZone="America/Toronto"
            />
          </span>
        )}
      </div>
      {hasResult && proposal && !running && (
        <>
          <div
            className="item-ai-result-cards"
            aria-label="Analysis result summary"
          >
            <article data-state={review ? "review" : "done"}>
              <span className="item-ai-card-label">
                <Icon name="check" />
                {clarified ? "Detail checks" : "Flyer evidence"}
              </span>
              <strong>{review ? "Needs review" : "Checks passed"}</strong>
              <small>
                {review
                  ? `${reviewCount || "Some"} review ${reviewCount === 1 ? "area" : "areas"}`
                  : clarified
                    ? "Includes user clarification"
                    : "Recorded checks passed"}
              </small>
            </article>
            <article data-state="waiting">
              <span className="item-ai-card-label">
                <Icon name="browse" />
                AI category
              </span>
              {typeof proposal.fields.category === "string" &&
              proposal.fields.category ? (
                <CategoryLabel category={proposal.fields.category} />
              ) : (
                <strong>Not recorded</strong>
              )}
              <small>Suggestion · accuracy unmeasured</small>
            </article>
            <article data-state={reference.state}>
              <span className="item-ai-card-label">
                <Icon name="trends" />
                Price reference
              </span>
              <strong>{reference.label}</strong>
              <small>
                {selectedReference?.product_name ||
                  proposal.reference?.series ||
                  proposal.reference?.family ||
                  reference.detail}
              </small>
              {reference.state === "review" &&
                proposal.reference?.status === "confirmed" && (
                  <small className="item-ai-candidate-label">
                    Candidate only
                  </small>
                )}
            </article>
          </div>
          {!!proposal.application && (
            <p className="item-ai-save-status">
              <Icon name="database" />
              {proposal.application.changes.length
                ? `${proposal.application.changes.length} ${proposal.application.changes.length === 1 ? "change" : "changes"} saved`
                : "No changes saved"}
              {!!proposal.application.confirmed?.length && (
                <span>
                  {" "}
                  · {proposal.application.confirmed.length}{" "}
                  {proposal.application.confirmed.length === 1
                    ? "field"
                    : "fields"}{" "}
                  already matched
                </span>
              )}
            </p>
          )}
          {review && (
            <div className="item-ai-review">
              <h3 ref={reviewHeading} tabIndex={-1}>
                What needs attention
              </h3>
              {areas.length === 0 ? (
                <p className="fineprint">
                  Check the suggested details against the original flyer.
                </p>
              ) : (
                <ul aria-label="Areas to review">
                  {areas.map((area) => (
                    <li key={area.key}>
                      <span className="item-ai-review-label">
                        <Icon name="info" />
                        {area.label}
                      </span>
                      <span>{area.help}</span>
                      {["price", "quantity"].includes(area.key) && (
                        <code>
                          {proposalText(proposal, `${area.key}_text`)}
                        </code>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="fineprint item-ai-meaning">
            Evidence checks, category suggestions and reference matching are
            separate. Review uncertain details in the original flyer.
          </p>
        </>
      )}
    </div>
  );
}
