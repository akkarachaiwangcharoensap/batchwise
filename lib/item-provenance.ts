import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { categorySeedPath } from "./category-overrides";
import { priceSeedPath } from "./price-overrides";
import type { FlyerItem, ItemProvenance, ItemHistoryEvent } from "./types";
import captureFailures from "../data/curated/capture-failures.json";

const captureMessages = new Map(Object.entries(captureFailures));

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

/** Add source-scoped metadata without changing prices, categories or matches. */
export function withItemProvenance<T extends FlyerItem>(
  row: T,
  detailed = false,
): T {
  const { extraction_source_hash: sourceHash, ...item } = row as T & {
    extraction_source_hash?: string | null;
  };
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
            fields?: Record<string, unknown>;
            field_origins?: Record<string, string>;
            issues?: string[];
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
        issues_count: result?.issues?.length ?? 0,
        ...(referenceEligible ? { reference_eligible: true } : {}),
      };
      if (detailed) {
        const reason =
          outcome === "failed"
            ? captureMessages.get(result?.code ?? "")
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
        if (result?.fields)
          provenance.proposal = {
            ...(result.field_origins
              ? { field_origins: result.field_origins }
              : {}),
            fields: result.fields,
            issues: result.issues ?? [],
            extracted_at: result.extracted_at,
          };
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
