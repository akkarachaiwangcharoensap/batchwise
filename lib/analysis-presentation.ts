import type { Job } from "./types";

export interface AnalysisResult {
  item_id: number;
  name: string;
  merchant: string;
  category: string;
  status: "checks_passed" | "needs_review" | "failed" | "skipped";
  at?: string | null;
  phase?: string | null;
  reason?: string | null;
  code?: string | null;
  recovery?: { scope: "weekly" | "item"; snapshot: string } | null;
}
export interface AnalysisFlyer {
  id: string;
  merchant: string;
  name: string;
  logoUrl?: string | null;
  validFrom: string | null;
  validTo: string | null;
  recent: boolean;
  offersByCategory: Record<string, number>;
}
export interface AnalysisOverview {
  selectableFlyers?: AnalysisFlyer[];
  latestFetch?: string | null;
  week: string;
  eligible: number;
  stored: number;
  flyers: number;
  stores: { name: string; logoUrl?: string | null; offers: number }[];
  categories: string[];
  excluded: {
    expired: number;
    upcoming: number;
    undated: number;
    unsupported_category: number;
    non_product: number;
  };
  results: AnalysisResult[];
  resultWeek?: string | null;
  resultProgress?: Job["analysis"];
}
export const resultLabels = {
  checks_passed: "Evidence checks passed",
  needs_review: "Needs review",
  failed: "Failed",
  skipped: "Skipped",
} as const;

export function activityLabel(event: NonNullable<Job["events"]>[number]) {
  const text = event.message.toLowerCase();
  if (/failed|error|timed out/.test(text))
    return {
      label: "Couldn’t finish this step. Saved work is kept.",
      status: "failed",
    };
  if (/review|flagged/.test(text))
    return {
      label: "Details saved for you to review.",
      status: "needs_review",
    };
  if (/skipped|ineligible/.test(text) && event.item_id)
    return {
      label: "Offer skipped because it is outside the analysis scope.",
      status: "skipped",
    };
  if (/evidence checks passed/.test(text))
    return {
      label: "Product details passed the evidence checks.",
      status: "checks_passed",
    };
  if (/reus|cach/.test(text))
    return {
      label: "Reusing saved work for this offer.",
      status: "checks_passed",
    };
  const labels: Record<string, string> = {
    inventory: "Eligible stored offers selected for this week.",
    capture: "Opening the original offer and saving evidence.",
    ocr: "Reading the offer’s text and prices.",
    llm: "Identifying product details and a possible category.",
    validation: "Checking product details against the flyer evidence.",
    done: "Analysis finished. Results are ready below.",
    cancelled: "Analysis stopped. Completed results are saved.",
    paused: "Analysis paused. Resume to continue saved work.",
    partial: "Results saved. Some offers still need another attempt.",
    queued: "Analysis is queued and will begin shortly.",
  };
  return {
    label: labels[event.stage] ?? "Working through stored offers.",
    status: event.stage === "done" ? "checks_passed" : "working",
  };
}
