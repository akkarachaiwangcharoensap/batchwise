import type { ItemProvenance, Job } from "./types";

type Proposal = NonNullable<ItemProvenance["proposal"]>;
export type CheckState =
  | "done"
  | "review"
  | "working"
  | "waiting"
  | "unavailable"
  | "no_match"
  | "stopped";
export const checkLabels: Record<CheckState, string> = {
  done: "Done",
  review: "Needs review",
  working: "In progress",
  waiting: "Not recorded",
  unavailable: "Unavailable",
  no_match: "No match",
  stopped: "Stopped",
};
const topics = [
  {
    key: "quantity",
    label: "Quantity",
    pattern: /quantity|unit|size|weight/i,
    help: "The unit is unclear.",
  },
  {
    key: "category",
    label: "Category",
    pattern: /category|classification/i,
    help: "Check this product’s category.",
  },
  {
    key: "reference",
    label: "Price reference",
    pattern: /reference|series|catalog/i,
    help: "Check reference compatibility.",
  },
  {
    key: "price",
    label: "Price",
    pattern: /price|pricing/i,
    help: "Check the price text with the flyer.",
  },
  {
    key: "product",
    label: "Product name",
    pattern: /product|title|name/i,
    help: "Check the product name.",
  },
];

const obsoletePurchaseNote =
  /^(?:Purchase condition|Model repeated conditions\.|Model omitted a source membership-price condition\.|Check possible purchase conditions|Price basis needs confirmation)/;

export function analysisReviewNotes(proposal?: ItemProvenance["proposal"]) {
  return [
    ...new Set([
      ...(proposal?.issues ?? []),
      ...(proposal?.application?.review ?? []),
    ]),
  ].filter((note) => !obsoletePurchaseNote.test(note));
}

export function needsAnalysisReview(provenance?: ItemProvenance) {
  const proposal = provenance?.proposal;
  if (analysisReviewNotes(proposal).length) return true;
  // Preserve unrecorded review reasons, but ignore a status caused solely by retired checks.
  const recorded =
    (proposal?.issues.length ?? 0) +
    (proposal?.application?.review.length ?? 0);
  return !recorded && provenance?.automatic?.status === "needs_review";
}

/** Group recorded warnings for scanning; preserve verbatim notes in the evidence view. */
export function reviewAreas(proposal?: ItemProvenance["proposal"]) {
  const groups = new Map<
    string,
    { key: string; label: string; help: string; notes: string[] }
  >();
  for (const note of analysisReviewNotes(proposal)) {
    const topic = topics.find((topic) => topic.pattern.test(note)) ?? {
      key: "other",
      label: "Other details",
      help: "Review the recorded notes.",
    };
    const group = groups.get(topic.key) ?? { ...topic, notes: [] };
    if (!group.notes.includes(note)) group.notes.push(note);
    groups.set(topic.key, group);
  }
  return [...groups.values()];
}

/** A confirmed family candidate alone never means a reference was applied. */
export function referenceOutcome(
  proposal?: ItemProvenance["proposal"],
  replacement?: { status: string },
) {
  if (replacement?.status === "pending")
    return {
      state: "working" as const,
      label: "Updating reference",
      detail: "Waiting for final verification.",
    };
  if (replacement?.status === "kept")
    return {
      state: "review" as const,
      label: "Saved reference kept",
      detail: "The new result did not replace it.",
    };
  const applied = proposal?.application?.reference_status;
  if (applied === "updated" || replacement?.status === "updated")
    return {
      state: "done" as const,
      label: "Reference updated",
      detail: "A compatible reference was saved.",
    };
  if (applied === "confirmed" || replacement?.status === "confirmed")
    return {
      state: "done" as const,
      label: "Reference confirmed",
      detail: "The saved reference passed the compatibility checks.",
    };
  if (applied === "review" || proposal?.reference?.status === "review")
    return {
      state: "review" as const,
      label: "Needs review",
      detail: "A reference series has not been approved by the final checks.",
    };
  if (applied === "excluded")
    return {
      state: "no_match" as const,
      label: "Not applied",
      detail: "This offer was excluded from automatic reference assignment.",
    };
  if (proposal?.reference?.status === "confirmed")
    return {
      state: "review" as const,
      label: "Candidate found",
      detail: "Reference family identified; application is not recorded.",
    };
  if (
    ["abstained", "no_candidates"].includes(proposal?.reference?.status ?? "")
  )
    return {
      state: "no_match" as const,
      label: "No suitable reference",
      detail: "No supported reference was selected.",
    };
  return {
    state: "unavailable" as const,
    label:
      proposal?.reference?.status === "unavailable"
        ? "Unavailable"
        : "Not checked",
    detail: "No verified reference result is recorded.",
  };
}

/** An interrupted newer run must not borrow a previous run's completed stages. */
export function hasNewerAttempt(provenance?: ItemProvenance, job?: Job | null) {
  if (!job || !["failed", "cancelled"].includes(job.status)) return false;
  const resultAt = Date.parse(
    provenance?.automatic?.extracted_at ??
      provenance?.automatic?.updated_at ??
      "",
  );
  return Number.isFinite(resultAt) && Date.parse(job.started_at) > resultAt;
}

export function analysisStages(
  provenance?: ItemProvenance,
  job?: Job | null,
  replacement?: { status: string },
) {
  const running =
    (!!job && ["queued", "running"].includes(job.status)) ||
    provenance?.automatic?.status === "running";
  const proposal = provenance?.proposal;
  const completed =
    !running &&
    !hasNewerAttempt(provenance, job) &&
    !!proposal &&
    ["extracted", "needs_review"].includes(provenance?.automatic?.status ?? "");
  const history = (provenance?.history ?? []).filter(
    (event) => event.method === "ocr_llm",
  );
  const captureStart = history
    .filter((event) => event.stage === "capture" && event.outcome === "running")
    .reduce((last, event) => Math.max(last, Date.parse(event.at) || 0), 0);
  const cutoff = Math.max(captureStart, Date.parse(job?.started_at ?? "") || 0);
  const trace = history
    .filter((event) => Date.parse(event.at) >= cutoff)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const definitions = [
    {
      stage: "capture",
      title: "Open flyer",
      icon: "browse",
      output: !!proposal?.evidence?.verified_title,
    },
    {
      stage: "ocr",
      title: "Read text",
      icon: "search",
      output: !!proposal?.evidence?.ocr_excerpt,
    },
    {
      stage: "llm",
      title: "Extract details",
      icon: "edit",
      output: !!proposal?.fields && Object.keys(proposal.fields).length > 0,
    },
    {
      stage: "reference",
      title: "Find reference",
      icon: "trends",
      output: !!proposal?.reference,
    },
    {
      stage: "validation",
      title: "Check evidence",
      icon: "check",
      output: !!proposal,
    },
    ...(provenance?.automatic?.stages
      ? [
          {
            stage: "application" as const,
            title: "Save details",
            icon: "check" as const,
            output: !!proposal?.application,
          },
        ]
      : []),
  ] as const;
  return definitions.map((step) => {
    const event = trace.find((event) => event.stage === step.stage);
    let state: CheckState = "waiting";
    if (running && (job?.stage ?? provenance?.automatic?.stage) === step.stage)
      state = "working";
    else if (
      !running &&
      !hasNewerAttempt(provenance, job) &&
      provenance?.automatic?.stages?.[step.stage] === "failed"
    )
      state = "stopped";
    else if (
      !running &&
      !hasNewerAttempt(provenance, job) &&
      provenance?.automatic?.stages?.[step.stage] === "done" &&
      !!provenance.automatic.stages
    )
      state =
        step.stage === "reference"
          ? referenceOutcome(proposal, replacement).state
          : step.stage === "validation" && needsAnalysisReview(provenance)
            ? "review"
            : "done";
    else if (completed && step.stage === "reference")
      state = referenceOutcome(proposal, replacement).state;
    else if (completed && step.stage === "validation")
      state = needsAnalysisReview(provenance) ? "review" : "done";
    else if ((completed && step.output) || event?.outcome === "succeeded")
      state = "done";
    else if (event?.outcome === "failed") state = "stopped";
    else if (event?.outcome === "running" && running) state = "working";
    return {
      ...step,
      state,
      label: running && state === "waiting" ? "Waiting" : checkLabels[state],
    };
  });
}

export function proposalText(proposal: Proposal | undefined, field: string) {
  const value = proposal?.fields[field];
  return typeof value === "string" && value.trim() ? value : "Not recorded";
}
