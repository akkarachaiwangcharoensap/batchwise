import { parseAnalysisSelection } from "./analysis-selection";
import fs from "node:fs";
import path from "node:path";
import { capabilities, getJob, stateDir } from "./datasets/server";
import { RequestError } from "./datasets/security";

function read(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
  } catch {
    return null;
  }
}

export function enrichmentStatus(itemId?: number) {
  const refresh = capabilities();
  const runtime = path.resolve(
    /*turbopackIgnore: true*/ process.env.ENRICHMENT_RUNTIME_DIR ||
      path.join(stateDir(), "enrichment-runtime"),
  );
  const verified = read(path.join(runtime, "verified-runtime.json"));
  const binary =
    process.env.ENRICHMENT_LLAMA_SERVER ||
    (typeof verified?.external_binary === "string"
      ? verified.external_binary
      : typeof verified?.binary === "string"
        ? path.resolve(runtime, verified.binary)
        : path.join(runtime, "llama-b12359/llama-b12359/llama-server"));
  const installed =
    fs.existsSync(/*turbopackIgnore: true*/ binary) &&
    [
      "verified-runtime.json",
      "SmolVLM-500M-Instruct-Q8_0.gguf",
      "tessdata/eng.traineddata",
      "tessdata/fra.traineddata",
    ].every((file) =>
      fs.existsSync(/*turbopackIgnore: true*/ path.join(runtime, file)),
    );
  const active = read(path.join(stateDir(), "enrichment.active.json"));
  const activeJob = typeof active?.id === "string" ? getJob(active.id) : null;
  const sameScope = activeJob?.analysis_item_id === itemId;
  const blocked =
    !sameScope && activeJob && ["queued", "running"].includes(activeJob.status);
  const runsRoot =
    itemId === undefined
      ? path.join(stateDir(), "enrichment")
      : path.join(stateDir(), "enrichment", "item-runs", String(itemId));
  const latest = read(path.join(runsRoot, "latest.json"));
  const report =
    typeof latest?.snapshot === "string" &&
    /^[a-f0-9]{64}$/.test(latest.snapshot)
      ? read(path.join(runsRoot, latest.snapshot, "report.json"))
      : null;
  let selection;
  try {
    selection = report?.selection
      ? parseAnalysisSelection(report.selection)
      : undefined;
  } catch {
    /* Invalid optional scope stays private. */
  }
  return {
    enabled: refresh.enabled && installed && !blocked,
    mode: refresh.mode,
    reason:
      refresh.reason ||
      (blocked
        ? "Another analysis is running. Wait for it to finish or open it to cancel."
        : "") ||
      (installed
        ? ""
        : "Install Tesseract and Playwright Chromium, then run npm run enrichment:setup on this computer before starting. CPU inference supports macOS, Windows and Linux."),
    job: sameScope ? activeJob : null,
    ...(blocked
      ? {
          blocking_href: activeJob.analysis_item_id
            ? `/item/${activeJob.analysis_item_id}#extraction-history`
            : "/data?tab=analysis",
        }
      : {}),
    run: report
      ? {
          ...(selection ? { selection } : {}),
          week: report.week,
          status: report.status,
          total: report.total,
          completed:
            (report.progress as { completed?: number } | undefined)
              ?.completed ?? 0,
          skipped_count: report.skipped_count ?? 0,
        }
      : null,
  };
}

/** Only the server-owned latest pointer is accepted; request paths/URLs are never used. */
export function enrichmentDownload(evidence = false): string {
  const root = path.join(stateDir(), "enrichment");
  const latest = read(path.join(root, "latest.json"));
  if (
    typeof latest?.snapshot !== "string" ||
    !/^[a-f0-9]{64}$/.test(latest.snapshot)
  )
    throw new RequestError(404, "No weekly analysis results yet.");
  const directory = path.join(root, latest.snapshot);
  const report = read(path.join(directory, "report.json"));
  if (!report) throw new RequestError(404, "No weekly analysis results yet.");
  // Private runtime log filenames are not part of the downloadable proposals.
  const { runtime: runtimeDetails, ...results } = report;
  const runtime = runtimeDetails as Record<string, unknown> | undefined;
  let events = "";
  try {
    events = fs.readFileSync(
      /*turbopackIgnore: true*/ path.join(directory, "events.jsonl"),
      "utf8",
    );
  } catch {
    /* A queued run may not have logged its first event. */
  }
  const itemsDirectory = path.join(directory, "items");
  // A download may race the worker's append; only newline-terminated events
  // are complete. The next download will include an in-progress final event.
  const completeEvents = events.split("\n");
  completeEvents.pop();
  const items = fs.existsSync(/*turbopackIgnore: true*/ itemsDirectory)
    ? fs
        .readdirSync(/*turbopackIgnore: true*/ itemsDirectory)
        .filter((file) => /^[a-f0-9]{64}\.json$/.test(file))
        .map((file) => read(path.join(itemsDirectory, file)))
        .filter(Boolean)
    : (results.items ?? []);
  return JSON.stringify({
    ...(evidence
      ? results
      : Object.fromEntries(
          [
            "version",
            "selection",
            "week",
            "week_end",
            "status",
            "total",
            "inventory_count",
            "skipped_count",
            "excluded_non_produce_count",
            "skipped",
            "flyers",
            "started_at",
            "finished_at",
            "updated_at",
            "automatic_population_allowed",
            "review_required",
          ].map((key) => [key, results[key]]),
        )),
    review_required: true,
    automatic_population_allowed: false,
    format: evidence ? "full-evidence" : "compact-summary",
    warning:
      "Automatic classification and OCR/LLM extraction can be inaccurate or wrong. Verify the original offer before using any result.",
    items: evidence
      ? items
      : (items as Record<string, unknown>[]).map((item) =>
          Object.fromEntries(
            [
              "item_id",
              "name",
              "merchant",
              "status",
              "extracted_at",
              "processed_at",
              "fields",
              "issues",
              "code",
              "reason",
              "phase",
              "stages",
              "clarification",
            ]
              .filter((key) => item[key] !== undefined)
              .map((key) => [key, item[key]]),
          ),
        ),
    runtime: runtime
      ? {
          backend: runtime.backend,
          text_only: runtime.text_only,
          threads: runtime.threads,
          cpu_verified: runtime.cpu_verified,
          peak_sampled_rss_bytes: runtime.peak_sampled_rss_bytes,
        }
      : null,
    events: completeEvents
      .filter(Boolean)
      .flatMap((line) => {
        try {
          const event = JSON.parse(line);
          return [
            {
              at: event.at,
              stage: event.stage,
              ...(event.item_id ? { item_id: event.item_id } : {}),
              message: event.message,
            },
          ];
        } catch {
          return [];
        }
      })
      .filter(
        (event, index, all) =>
          !index ||
          event.stage !== all[index - 1].stage ||
          event.message !== all[index - 1].message,
      ),
  });
}
