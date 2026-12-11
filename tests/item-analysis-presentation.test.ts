import test from "node:test";
import assert from "node:assert/strict";
import {
  analysisStages,
  hasNewerAttempt,
  needsAnalysisReview,
  analysisReviewNotes,
  proposalText,
  referenceOutcome,
  reviewAreas,
} from "../lib/item-analysis-presentation";
import type { ItemProvenance, Job } from "../lib/types";

const result: ItemProvenance = {
  manual_fields: [],
  automatic: {
    status: "needs_review",
    stage: "validation",
    updated_at: "2026-11-25T12:00:00Z",
    extracted_at: "2026-11-25T12:00:00Z",
    issues_count: 3,
  },
  history: [],
  proposal: {
    fields: {
      product: "Salmon fillets",
      category: "seafood",
      price_text: "12.99 /1b 28.64 /kg",
      quantity_text: "1b",
      conditions: [],
    },
    issues: [
      "Quantity lacks a supported explicit unit or contains ambiguous terms.",
      "Extracted price does not unambiguously agree with the source price.",
      "Purchase conditions include validity dates or unrelated date text.",
    ],
    application: {
      changes: [],
      confirmed: ["name"],
      review: [
        "Check possible purchase conditions before using these prices or quantities.",
      ],
      reference_status: "review",
    },
    evidence: {
      verified_title: "Salmon fillets",
      verified_price: "12.99",
      ocr_excerpt: "Salmon $12.99 /lb",
    },
    reference: {
      status: "confirmed",
      family: "Salmon",
      series: "Salmon, per kilogram",
    },
  },
};
test("review groups summarize flags without rewriting ambiguous extracted text", () => {
  const before = structuredClone(result);
  const areas = reviewAreas(result.proposal);
  assert.deepEqual(
    areas.map((area) => area.key),
    ["quantity", "price"],
  );
  assert.equal(analysisReviewNotes(result.proposal).length, 2);
  assert.equal(proposalText(result.proposal, "quantity_text"), "1b");
  assert.deepEqual(result, before);
});
test("a confirmed family remains a candidate until the final reference decision", () => {
  const proposal = structuredClone(result.proposal!);
  assert.equal(referenceOutcome(proposal).state, "review");
  proposal.application!.reference_status = "updated";
  assert.equal(referenceOutcome(proposal).label, "Reference updated");
  proposal.application = undefined;
  assert.equal(referenceOutcome(proposal).label, "Candidate found");
  proposal.application = {
    changes: [],
    review: [],
    reference_status: "excluded",
  };
  assert.equal(referenceOutcome(proposal).label, "Not applied");
  assert.equal(
    referenceOutcome(proposal, { status: "pending" }).state,
    "working",
  );
  assert.equal(
    referenceOutcome(proposal, { status: "kept" }).label,
    "Saved reference kept",
  );
});
test("the stage diagram separates evidence review from reference compatibility", () => {
  assert.deepEqual(
    analysisStages(result).map((stage) => [stage.stage, stage.state]),
    [
      ["capture", "done"],
      ["ocr", "done"],
      ["llm", "done"],
      ["reference", "review"],
      ["validation", "review"],
    ],
  );
  const missing = structuredClone(result);
  delete missing.proposal!.evidence;
  const stages = analysisStages(missing);
  assert.equal(stages[0].state, "waiting");
  assert.equal(stages[1].state, "waiting");
});
test("a new running or failed attempt cannot inherit completed stages from older output", () => {
  const job: Job = {
    id: "newer",
    dataset: "enrichment",
    status: "running",
    stage: "ocr",
    started_at: "2026-11-25T13:00:00Z",
    message: "Reading text",
  };
  const prior = structuredClone(result);
  prior.history = [
    {
      at: "2026-11-25T11:00:00Z",
      method: "ocr_llm",
      stage: "capture",
      outcome: "succeeded",
    },
  ];
  assert.deepEqual(
    analysisStages(prior, job).map((stage) => stage.state),
    ["waiting", "working", "waiting", "waiting", "waiting"],
  );
  job.status = "failed";
  assert.equal(hasNewerAttempt(prior, job), true);
  assert.ok(
    analysisStages(prior, job).every((stage) => stage.state !== "done"),
  );
});
test("unavailable and absent reference evidence is not treated as a completed match", () => {
  const proposal = structuredClone(result.proposal!);
  proposal.application = undefined;
  for (const status of ["abstained", "no_candidates"] as const) {
    proposal.reference = { status };
    assert.equal(referenceOutcome(proposal).state, "no_match");
  }
  proposal.reference = { status: "unavailable" };
  assert.equal(referenceOutcome(proposal).state, "unavailable");
  delete proposal.reference;
  assert.equal(referenceOutcome(proposal).label, "Not checked");
});

test("a failed save retains explicit completed predecessor stages", () => {
  const failed = structuredClone(result);
  failed.automatic!.status = "failed";
  failed.automatic!.stage = "application";
  failed.automatic!.stages = {
    capture: "done",
    ocr: "done",
    llm: "done",
    reference: "done",
    validation: "done",
    application: "failed",
  };
  assert.deepEqual(
    analysisStages(failed).map((step) => [step.stage, step.state]),
    [
      ["capture", "done"],
      ["ocr", "done"],
      ["llm", "done"],
      ["reference", "review"],
      ["validation", "review"],
      ["application", "stopped"],
    ],
  );
});

test("retired purchase checks in saved results do not request review", () => {
  const prior = structuredClone(result);
  prior.proposal!.issues = [
    "Purchase condition is not copied from OCR evidence.",
    "Model repeated conditions.",
    "Model omitted a source membership-price condition.",
  ];
  prior.proposal!.application!.review = [
    "Check possible purchase conditions before using these prices or quantities.",
    "Price basis needs confirmation for ‘When you buy 2’.",
  ];
  assert.equal(needsAnalysisReview(prior), false);
  assert.deepEqual(reviewAreas(prior.proposal), []);
  assert.equal(
    analysisStages(prior).find((step) => step.stage === "validation")!.state,
    "done",
  );
  prior.proposal!.application!.review.push(
    "Price needs confirmation. Visible amounts are $2.00, $4.00.",
  );
  assert.equal(needsAnalysisReview(prior), true);
  assert.equal(reviewAreas(prior.proposal)[0].key, "price");
});
