import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { categorySeedPath } from "./category-overrides";
import { priceSeedPath } from "./price-overrides";
import type { FlyerItem, ItemProvenance, ItemHistoryEvent } from "./types";
import captureFailures from "../data/curated/capture-failures.json";
import { withProductDetails } from "./product-details";

const captureMessages = new Map(Object.entries(captureFailures));
type Proposal = NonNullable<ItemProvenance["proposal"]>;

const cache = new Map<
  string,
  { signature: string; value: Record<string, unknown> }
>();
function read(file: string): Record<string, unknown> | null {
  try {
    const stat = fs.statSync(/*turbopackIgnore: true*/ file);
    const signature = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    const old = cache.get(file);
    if (old?.signature === signature) return old.value;
    if (stat.size > 10_000_000) return null;
    const value = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"),
    );
    cache.delete(file);
    cache.set(file, { signature, value });
    if (cache.size > 256) cache.delete(cache.keys().next().value!);
    return value;
  } catch {
    cache.delete(file);
    return null;
  }
}

function manualHistory(
  file: string,
  key: string | undefined,
  field: "price" | "category",
): ItemHistoryEvent[] {
  if (!key) return [];
  const seed = read(file);
  const rows = (Array.isArray(seed?.history) ? seed.history : []) as Record<
    string,
    unknown
  >[];
  const events = rows
    .filter((row) => row && row.key === key && typeof row.at === "string")
    .map((row) => ({
      at: row.at as string,
      method: "manual" as const,
      stage: field,
      outcome: "succeeded",
      message:
        row[field] === null
          ? `Manual ${field} correction removed; source value restored.`
          : `Manual ${field} saved: ${String(row[field])}.`,
    }));
  if (!events.length) {
    const entry = (Array.isArray(seed?.entries) ? seed.entries : []).find(
      (r: Record<string, unknown>) => r.key === key,
    );
    if (entry && typeof entry.updated_at === "string")
      events.push({
        at: entry.updated_at,
        method: "manual",
        stage: field,
        outcome: "succeeded",
        message: `Manual ${field} saved: ${String(entry[field])}.`,
      });
  }
  return events;
}

function legacyEvidence(
  root: string,
  itemId: number,
  sourceHash: string | null | undefined,
  sourceKey: string,
  extractedAt: string | undefined,
): Proposal["evidence"] {
  if (!sourceHash || !extractedAt || !Number.isSafeInteger(itemId)) return;
  const folder = path.join(root, "enrichment", "item-runs", String(itemId));
  const snapshot = read(path.join(folder, "latest.json"))?.snapshot;
  if (typeof snapshot !== "string" || !/^[a-f0-9]{64}$/.test(snapshot)) return;
  const base = path.join(folder, snapshot);
  try {
    const items = path.join(base, "items");
    const names = fs
      .readdirSync(/*turbopackIgnore: true*/ items)
      .filter((name) => /^[a-f0-9]{64}\.json$/.test(name));
    if (names.length !== 1) return;
    const report = read(path.join(items, names[0]));
    const evidence = report?.evidence as
      { capture_run?: string; source_fingerprint?: string } | undefined;
    if (
      report?.item_id !== itemId ||
      report.extracted_at !== extractedAt ||
      typeof evidence?.capture_run !== "string" ||
      !/^[a-f0-9-]{36}$/.test(evidence.capture_run) ||
      !evidence.source_fingerprint
    )
      return;
    const manifest = read(
      path.join(base, "captures", evidence.capture_run, "manifest.json"),
    );
    if (!Array.isArray(manifest?.items)) return;
    const [flyer, offer, , title] = JSON.parse(sourceKey);
    const captured = manifest.items.find(
      (row) =>
        row?.item_id === itemId &&
        row.content_hash === sourceHash &&
        row.fingerprint === evidence.source_fingerprint &&
        row.evidence?.source === "flipp_item_popup" &&
        String(row.evidence.source_item_id) === String(offer) &&
        String(row.evidence.source_flyer_id) === String(flyer) &&
        row.evidence.title === title,
    )?.evidence;
    if (!captured) return;
    const ocr = report.ocr as { text?: string } | undefined;
    return {
      verified_title: captured.title.slice(0, 300),
      verified_description:
        typeof captured.description === "string"
          ? captured.description.slice(0, 600)
          : null,
      verified_price:
        typeof captured.price === "string" || typeof captured.price === "number"
          ? String(captured.price).slice(0, 32)
          : null,
      ocr_excerpt: typeof ocr?.text === "string" ? ocr.text.slice(0, 1200) : "",
      model_fields: report.model_fields as Record<string, unknown> | undefined,
      conditions_complete: captured.conditions_complete === true,
    };
  } catch {
    return;
  }
}

/** Add source-scoped metadata without changing prices, categories or matches. */
export function withItemProvenance<T extends FlyerItem>(
  row: T,
  detailed = false,
): T {
  const corrected = withProductDetails(row, detailed);
  const { extraction_source_hash: sourceHash, ...item } = corrected;
  const manual: ("price" | "category")[] = [];
  if (item.price_basis === "manual") manual.push("price");
  if (item.category_basis === "manual") manual.push("category");
  const provenance: ItemProvenance = { manual_fields: manual, automatic: null };
  let hiddenManual: Record<string, unknown> = {};
  if (item.category_key) {
    const key = createHash("sha256").update(item.category_key).digest("hex");
    const root = path.resolve(
      /*turbopackIgnore: true*/ process.env.PIPELINE_STATE_DIR || "data/state",
    );
    const audit = read(
      path.join(root, "enrichment", "item-history", `${key}.json`),
    );
    if (
      audit?.identity === item.category_key &&
      audit.hidden_manual_activity &&
      typeof audit.hidden_manual_activity === "object"
    )
      hiddenManual = audit.hidden_manual_activity as Record<string, unknown>;
    if (
      audit?.identity === item.category_key &&
      audit.source_hash === sourceHash &&
      audit.source_price ===
        (item.source_price === undefined ? item.price : item.source_price) &&
      typeof audit.stage === "string" &&
      typeof audit.outcome === "string"
    ) {
      const result = audit.result as
        | {
            status?: string;
            code?: string;
            phase?: string;
            extracted_at?: string;
            analysis_snapshot?: string;
            fields?: Record<string, unknown>;
            field_origins?: Record<string, string>;
            issues?: string[];
            application?: NonNullable<
              ItemProvenance["proposal"]
            >["application"];
            detail_evidence?: Proposal["evidence"];
            reference_classification?: Proposal["reference"];
            stages?: Record<string, "done" | "failed">;
            clarification?: Proposal["clarification"];
          }
        | undefined;
      const outcome = String(audit.outcome);
      // Completed validation follows exact live offer identity verification at
      // capture. Match that source title even if the model read a merchant name.
      // Keep its incorrect proposal and review warnings visible for review.
      const referenceEligible =
        outcome === "succeeded" &&
        audit.stage === "validation" &&
        ["checks_passed", "needs_review"].includes(result?.status ?? "") &&
        item.category === "produce" &&
        result?.fields?.category === "produce" &&
        !!item.name.trim() &&
        !item.product_correction?.manual_fields.some((field) =>
          ["name", "brand", "description"].includes(field),
        ) &&
        Array.isArray(result.issues) &&
        !result.issues.some(
          (issue) => typeof issue !== "string" || /category/i.test(issue),
        );
      const active = read(path.join(root, "enrichment.active.json"));
      const job =
        typeof active?.id === "string" && /^[a-f0-9-]{36}$/.test(active.id)
          ? read(path.join(root, "jobs", `${active.id}.json`))
          : null;
      let working =
        job?.status === "running" &&
        (job.analysis as { current_item?: { item_id: number } } | undefined)
          ?.current_item?.item_id === item.item_id;
      if (working && typeof job?.pid === "number") {
        try {
          process.kill(job.pid, 0);
        } catch {
          working = false;
        }
      }
      provenance.automatic = {
        status:
          outcome === "skipped"
            ? "skipped"
            : outcome === "running"
              ? working
                ? "running"
                : "pending"
              : outcome === "cancelled" || outcome === "paused"
                ? "cancelled"
                : outcome === "failed"
                  ? "failed"
                  : audit.stage === "validation"
                    ? result?.status === "needs_review"
                      ? "needs_review"
                      : "extracted"
                    : "pending",
        stage: String(audit.stage),
        updated_at: String(audit.updated_at),
        extracted_at: result?.extracted_at,
        ...(detailed && result?.analysis_snapshot
          ? { analysis_snapshot: result.analysis_snapshot }
          : {}),
        issues_count: result?.issues?.length ?? 0,
        ...(result?.stages ? { stages: result.stages } : {}),
        ...(referenceEligible ? { reference_eligible: true } : {}),
      };
      if (detailed) {
        const reason =
          outcome === "failed"
            ? (captureMessages.get(result?.code ?? "") ??
              new Map<string, string>([
                [
                  "reference_unavailable",
                  "Reference classification could not finish. Extracted details are saved; retry this step.",
                ],
                [
                  "application_failed",
                  "Verified details could not be saved. Retry this step.",
                ],
                [
                  "validation_failed",
                  "Evidence checks could not finish. Saved extraction is kept; retry this step.",
                ],
                [
                  "inference_timeout",
                  "The model timed out. Saved earlier steps are kept.",
                ],
                [
                  "invalid_model_output",
                  "The offer text or model output needs correction or another attempt.",
                ],
                [
                  "ocr_timeout",
                  "Reading the offer text timed out. Retry this step.",
                ],
                [
                  "extraction_error",
                  "This analysis step could not finish. Saved earlier steps are kept.",
                ],
              ]).get(result?.code ?? ""))
            : undefined;
        if (reason) provenance.automatic.reason = reason;
        provenance.history = (
          Array.isArray(audit.events) ? audit.events : []
        ).map((event: Record<string, unknown>) => ({
          at: String(event.at),
          method: "ocr_llm",
          stage:
            reason &&
            event.at === audit.updated_at &&
            event.outcome === "failed" &&
            event.stage === "validation"
              ? "capture"
              : String(event.stage),
          outcome: String(event.outcome),
          message:
            reason &&
            event.at === audit.updated_at &&
            event.outcome === "failed"
              ? reason
              : event.message
                ? String(event.message)
                : undefined,
        }));
        if (result?.fields) {
          const evidence =
            result.detail_evidence ??
            legacyEvidence(
              root,
              item.item_id,
              sourceHash,
              item.category_key,
              result.extracted_at,
            );
          provenance.proposal = {
            ...(result.clarification
              ? { clarification: result.clarification }
              : {}),
            ...(result.field_origins
              ? { field_origins: result.field_origins }
              : {}),
            fields: result.fields,
            issues: result.issues ?? [],
            extracted_at: result.extracted_at,
            ...(result.application ? { application: result.application } : {}),
            ...(evidence ? { evidence } : {}),
            ...(result.reference_classification
              ? { reference: result.reference_classification }
              : {}),
          };
        }
      }
    }
  }
  if (detailed)
    provenance.history = [
      ...(provenance.history ?? []),
      ...manualHistory(categorySeedPath(), item.category_key, "category"),
      ...manualHistory(priceSeedPath(), item.price_key, "price"),
    ]
      .filter(
        (event) =>
          event.method !== "manual" ||
          !Array.isArray(hiddenManual[event.stage]) ||
          !(hiddenManual[event.stage] as unknown[]).includes(
            createHash("sha256")
              .update(
                JSON.stringify([
                  event.stage === "price" ? item.price_key : item.category_key,
                  event.at,
                ]),
              )
              .digest("hex"),
          ),
      )
      .sort((a, b) => b.at.localeCompare(a.at));
  return { ...item, provenance } as unknown as T;
}
