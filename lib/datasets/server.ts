import fs from "node:fs";
import { readDatasetQueries } from "./read-queries";
import { dataFiles } from "./files";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  dbPath,
  datasetPath,
  DbUnavailable,
  getDb,
  getStatscanDb,
} from "../db";
import { datasetMeta } from "../benchmark";
import type { DatasetStatus, Job } from "../types";
import { RequestError, refreshMode } from "./security";
import { DATASET_REGISTRY } from "./registry";
import { pipelinePython } from "../pipeline-python";
import {
  parseAnalysisSelection,
  type AnalysisSelection,
} from "../analysis-selection";
import { validFlyerIds } from "../flyer-selection";

function pythonExecutable(): string {
  return pipelinePython();
}
export function stateDir(): string {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.PIPELINE_STATE_DIR || "data/state",
  );
}
function read<T>(file: string): T | null {
  try {
    return JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"),
    ) as T;
  } catch {
    return null;
  }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ENRICHMENT_FAILURES = new Map([
  [
    "analysis_memory_unavailable",
    "Model memory cannot be measured safely. Install requirements-enrichment.txt and check process permissions, then Resume analysis.",
  ],
  [
    "analysis_memory_limit",
    "The local model reached its memory budget and was stopped. Saved work is retained; use smol500m and Resume analysis.",
  ],
  [
    "analysis_selection_unavailable",
    "Some selected flyers are no longer active. Reload the overview and choose again.",
  ],
  [
    "resume_item_changed",
    "This offer or its analysis settings changed. Reload the item and analyze it again.",
  ],
  [
    "tesseract_missing",
    "Tesseract was not found. Install it or configure ENRICHMENT_TESSERACT, then Resume analysis.",
  ],
  [
    "chromium_missing",
    "Chromium was not found. Run npx playwright install chromium, then Resume analysis.",
  ],
  [
    "runtime_missing",
    "The CPU model/runtime is missing or changed. Run npm run enrichment:setup, then Resume analysis.",
  ],
  [
    "extraction_runtime_failed",
    "The local extraction runtime failed repeatedly. Saved proposals are retained; inspect the worker log, then Resume analysis.",
  ],
  [
    "runtime_start_failed",
    "The CPU model could not start safely. Saved work is retained; check the runtime setup and worker log, then Resume analysis.",
  ],
  [
    "capture_runtime_failed",
    "The flyer capture worker could not continue. Saved work is retained; check Chromium and the worker log, then Resume analysis.",
  ],
  [
    "analysis_storage_failed",
    "Analysis cannot save its evidence or progress. Free disk space or repair storage, then Resume analysis.",
  ],
  [
    "analysis_resources_exhausted",
    "Analysis ran out of memory or process resources. Free resources, then Resume analysis; saved work is retained.",
  ],
  [
    "analysis_access_denied",
    "Analysis cannot access required files or processes. Check permissions, then Resume analysis; saved work is retained.",
  ],
]);
export function completedItemAnalysisSnapshot(
  id: string,
  itemId: number,
): string | null {
  if (!UUID.test(id)) return null;
  const job = read<
    Job & { result?: { enrichment_status?: string; snapshot?: string } }
  >(path.join(stateDir(), "jobs", `${id}.json`));
  const snapshot = job?.result?.snapshot ?? "";
  return job?.dataset === "enrichment" &&
    job.status === "done" &&
    job.analysis_item_id === itemId &&
    job.result?.enrichment_status === "done" &&
    /^[a-f0-9]{64}$/.test(snapshot)
    ? snapshot
    : null;
}

/** A clarification can resume either an individual or weekly run. */
export function completedClarificationAnalysis(
  id: string,
  itemId: number,
  revision: string,
): boolean {
  if (!UUID.test(id) || !/^[a-f0-9]{64}$/.test(revision)) return false;
  const job = read<
    Job & {
      analysis_recovery?: { item_id: number; revision: string };
      result?: { enrichment_status?: string };
    }
  >(path.join(stateDir(), "jobs", `${id}.json`));
  return (
    job?.dataset === "enrichment" &&
    job.status === "done" &&
    job.result?.enrichment_status === "done" &&
    job.analysis_recovery?.item_id === itemId &&
    job.analysis_recovery.revision === revision
  );
}

export function getJob(id: string): Job | null {
  if (!UUID.test(id)) return null;
  const job = read<
    Job & {
      pid?: number;
      result?: {
        flyer_status?: string;
        matching_error?: string;
        matching?: unknown;
        statscan_status?: "available" | "loaded" | "failed";
        code?: string;
      };
      analysis?: Job["analysis"];
    }
  >(path.join(stateDir(), "jobs", `${id}.json`));
  if (!job) return null;
  if (["queued", "running"].includes(job.status) && job.pid) {
    try {
      process.kill(job.pid, 0);
    } catch {
      job.status = "failed";
      job.stage = "failed";
      job.message = "Worker stopped unexpectedly. Retry this dataset.";
    }
  }
  let selection;
  try {
    selection = job.analysis_selection
      ? parseAnalysisSelection(job.analysis_selection)
      : undefined;
  } catch {
    /* Withhold invalid optional metadata. */
  }
  // Do not disclose paths, worker PIDs, tracebacks or result internals through status routes.
  return {
    id: job.id,
    dataset: job.dataset,
    ...(job.dataset === "enrichment" && selection
      ? { analysis_selection: selection }
      : {}),
    ...(job.analysis_item_id !== undefined
      ? { analysis_item_id: job.analysis_item_id }
      : {}),
    status: job.status,
    stage: job.stage,
    message:
      job.status === "failed"
        ? job.dataset === "flyers"
          ? job.result?.flyer_status
            ? "Flyers were saved, but price matching failed. Open Sources & tools to rebuild comparisons."
            : "Flyer ingestion did not finish. Some offers may have updated; retry the refresh."
          : job.dataset === "enrichment"
            ? job.result?.code === "resume_source_changed"
              ? "The weekly offers or analysis settings changed. Select Start Analysis to create a fresh run."
              : ENRICHMENT_FAILURES.get(job.result?.code ?? "") ||
                "Weekly analysis stopped. Saved proposals are retained. Check the worker log for the cause, then Resume analysis."
            : job.dataset === "statscan" && job.result?.matching_error
              ? "Statistics Canada data was loaded, but comparisons could not be rebuilt. Open Sources & tools to rebuild comparisons."
              : "The data update did not finish. Existing data is retained; try loading it again."
        : job.message,
    started_at: job.started_at,
    finished_at: job.finished_at,
    ...(job.dataset === "enrichment"
      ? {
          cancel_requested:
            ["queued", "running"].includes(job.status) &&
            fs.existsSync(
              /*turbopackIgnore: true*/ path.join(
                stateDir(),
                "jobs",
                `${id}.cancel`,
              ),
            ),
        }
      : {}),
    ...(job.dataset === "enrichment"
      ? {
          analysis: job.analysis
            ? {
                week: job.analysis.week,
                total: job.analysis.total,
                completed: job.analysis.completed,
                checked: job.analysis.checked,
                flagged: job.analysis.flagged,
                errors: job.analysis.errors,
                cache_hits: job.analysis.cache_hits,
                elapsed_seconds: job.analysis.elapsed_seconds,
                remaining_seconds: job.analysis.remaining_seconds,
                outcome: job.analysis.outcome,
                skipped_count: job.analysis.skipped_count,
                current_item: job.analysis.current_item
                  ? {
                      item_id: job.analysis.current_item.item_id,
                      name: job.analysis.current_item.name,
                      merchant: job.analysis.current_item.merchant,
                      source_url:
                        /^https:\/\/(?:www\.)?flipp\.com\/(?:en-ca|fr-ca)\/(?:[^/]+\/)?item\/\d+(?:-|[?/#]|$)/.test(
                          job.analysis.current_item.source_url ?? "",
                        )
                          ? job.analysis.current_item.source_url
                          : undefined,
                    }
                  : null,
              }
            : undefined,
          events: job.events
            ?.slice(-30)
            .map(({ at, stage, message, item_id, name, merchant }) => ({
              at,
              stage,
              message,
              item_id,
              name,
              merchant,
            })),
        }
      : {}),
    ...(job.dataset === "flyers"
      ? {
          ...(job.result?.flyer_status === "ok" ||
          job.result?.flyer_status === "partial"
            ? {
                flyer_result: {
                  source_status: job.result.flyer_status,
                  comparison_status: job.result.matching_error
                    ? ("failed" as const)
                    : job.result.matching
                      ? ("checked" as const)
                      : ("not_run" as const),
                  ...(["available", "loaded", "failed"].includes(
                    job.result.statscan_status ?? "",
                  )
                    ? { statscan_status: job.result.statscan_status }
                    : {}),
                },
              }
            : {}),
          progress: job.progress
            ? {
                stage: job.progress.stage,
                message: job.progress.message,
                current_store: job.progress.current_store,
                flyers_fetched: job.progress.flyers_fetched,
                items_written: job.progress.items_written,
                items_removed: job.progress.items_removed,
                errors: job.progress.errors,
                updated_at: job.progress.updated_at,
              }
            : undefined,
          events: job.events
            ?.slice(-30)
            .map(({ at, stage, message }) => ({ at, stage, message })),
        }
      : {}),
  };
}
/** A marker avoids signalling an arbitrary or recycled PID from a web request. */
export function cancelEnrichment(id: string): Job {
  const job = getJob(id);
  if (!job || job.dataset !== "enrichment")
    throw new RequestError(404, "Analysis job not found.");
  if (!["queued", "running"].includes(job.status)) return job;
  const active = read<{ id: string }>(
    path.join(stateDir(), "enrichment.active.json"),
  );
  if (active?.id !== id)
    throw new RequestError(
      409,
      "A different analysis is active. Refresh before cancelling.",
    );
  const file = path.join(stateDir(), "jobs", `${id}.cancel`);
  fs.closeSync(fs.openSync(/*turbopackIgnore: true*/ file, "a", 0o600));
  return getJob(id)!;
}

export function capabilities(): DatasetStatus["refresh"] {
  const mode = refreshMode();
  const python = pythonExecutable();
  let reason =
    mode === "disabled"
      ? "Use npm run dev:local, or configure token mode on a persistent Node host."
      : "";
  if (
    !fs.existsSync(/*turbopackIgnore: true*/ python) ||
    !fs.existsSync(/*turbopackIgnore: true*/ "grocery_pipeline/__main__.py")
  )
    reason =
      "Configure PIPELINE_PYTHON and install the Python pipeline on this persistent host.";
  try {
    let writableParent = path.dirname(stateDir());
    while (
      !fs.existsSync(writableParent) &&
      path.dirname(writableParent) !== writableParent
    )
      writableParent = path.dirname(writableParent);
    if (!fs.statSync(writableParent).isDirectory())
      throw new Error("Worker storage parent is not a directory.");
    fs.accessSync(
      /* turbopackIgnore: true */ writableParent,
      fs.constants.W_OK,
    );
  } catch {
    reason =
      "The pipeline needs writable persistent storage. Create PIPELINE_STATE_DIR’s parent first.";
  }
  return {
    enabled: !reason,
    mode,
    reason,
    flyersPostal: flyerDownloadsEnabled(mode),
    flyers: flyerDownloadsEnabled(mode) && !!process.env.FLYER_LOCATIONS,
  };
}
function flyerDownloadsEnabled(mode: string): boolean {
  return (
    process.env.FLYER_REFRESH_ENABLED === "1" ||
    (process.env.FLYER_REFRESH_ENABLED === undefined && mode === "local")
  );
}

export function datasetJobs(): Job[] {
  return [...DATASET_REGISTRY, { id: "enrichment" }].flatMap(({ id }) => {
    const active = read<{ id: string }>(
      path.join(stateDir(), `${id}.active.json`),
    );
    const job = active ? getJob(active.id) : null;
    return job ? [job] : [];
  });
}

export async function getDatasetStatus(): Promise<DatasetStatus> {
  try {
    getDb();
  } catch (error) {
    // A fresh checkout has no flyer source yet. Status must still expose the
    // protected worker controls and active jobs without initializing that source.
    if (
      !(error instanceof DbUnavailable) ||
      error.code !== "flyer_data_missing"
    )
      throw error;
    let statscan: DatasetStatus["datasets"]["statscan"] = null;
    let monthlyRecords: number | undefined;
    try {
      const source = getStatscanDb();
      statscan =
        (source
          .prepare(
            "SELECT finished_at,release_date,(SELECT MAX(ref_month) FROM prices) AS latest_month,rows_read,generation_id FROM ingest_runs WHERE EXISTS(SELECT 1 FROM prices) ORDER BY id DESC LIMIT 1",
          )
          .get() as
          NonNullable<DatasetStatus["datasets"]["statscan"]> | undefined) ??
        null;
      monthlyRecords = (
        source.prepare("SELECT COUNT(*) AS n FROM prices").get() as {
          n: number;
        }
      ).n;
    } catch (error) {
      if (!(error instanceof DbUnavailable)) throw error;
    }
    const jobs = datasetJobs();
    return {
      datasets: {
        generation: `flyers:missing:${statscan?.generation_id ?? "missing"}`,
        statscan: statscan ?? null,
        matcher: null,
      },
      registry: DATASET_REGISTRY.map((entry) => ({
        id: entry.id,
        label: entry.label,
        source: entry.source,
        cadence: entry.cadence,
        lastSuccess:
          entry.id === "statscan" ? (statscan?.finished_at ?? null) : null,
        nextSuggested: null,
        status:
          jobs.find(
            (job) =>
              job.dataset === entry.id &&
              ["queued", "running", "failed"].includes(job.status),
          )?.status ??
          (entry.id === "statscan" && statscan ? "ready" : "unavailable"),
      })),
      overview: {
        flyerItems: 0,
        monthlyRecords,
        storage: [],
        flyerUpdates: [],
        files: dataFiles(),
      },
      flyers: null,
      refresh: capabilities(),
      jobs,
      lastCheck: read<{ checked_at: string }>(
        path.join(stateDir(), "statscan-check.json"),
      ),
    };
  }
  // Resolve metadata helpers before retaining a connection. A helper may reopen
  // attachments when a worker atomically replaces a database file.
  const datasets = datasetMeta();
  let db = getDb();
  const hasBenchmark = (
    db.prepare("PRAGMA database_list").all() as { name: string }[]
  ).some((entry) => entry.name === "benchmark");
  const hasStatscan = (
    db.prepare("PRAGMA database_list").all() as { name: string }[]
  ).some((entry) => entry.name === "statscan");
  const run = db
    .prepare(
      "SELECT finished_at,status FROM fetch_runs ORDER BY id DESC LIMIT 1",
    )
    .get() as { finished_at: string | null; status: string } | undefined;
  const jobs = datasetJobs();
  const lastCheck = read<{ checked_at: string }>(
    path.join(stateDir(), "statscan-check.json"),
  );
  const registry = DATASET_REGISTRY.map((entry) => {
    const lastSuccess =
      entry.id === "flyers"
        ? (run?.finished_at ?? null)
        : entry.id === "statscan"
          ? (datasets.statscan?.finished_at ?? null)
          : (datasets.matcher?.finished_at ?? null);
    const checked =
      entry.id === "statscan"
        ? (lastCheck?.checked_at ?? lastSuccess)
        : lastSuccess;
    const utc =
      checked && !/(Z|[+-]\d{2}:\d{2})$/.test(checked)
        ? checked.replace(" ", "T") + "Z"
        : checked;
    const nextSuggested =
      entry.checkDays && utc
        ? new Date(Date.parse(utc) + entry.checkDays * 86400000).toISOString()
        : null;
    const active = jobs.find(
      (job) =>
        job.dataset === entry.id &&
        ["running", "queued", "failed"].includes(job.status),
    );
    return {
      id: entry.id,
      label: entry.label,
      source: entry.source,
      cadence: entry.cadence,
      lastSuccess,
      nextSuggested,
      status:
        active?.status ??
        (lastSuccess
          ? entry.id === "matcher" && !datasets.matcher?.ready
            ? "pending"
            : "ready"
          : "unavailable"),
    };
  });
  const comparisonColumns = hasBenchmark
    ? (db.prepare("PRAGMA benchmark.table_info(build_runs)").all() as {
        name: string;
      }[])
    : [];
  const visibleBuilds = comparisonColumns.some(
    (column) => column.name === "removed_at",
  )
    ? "WHERE b.removed_at IS NULL"
    : "";
  const history = await readDatasetQueries({
    comparisonUpdates: hasBenchmark
      ? `
    SELECT b.id,b.finished_at,b.rows_read,b.matched,b.comparable,
      (SELECT COUNT(*) FROM benchmark.matches m WHERE m.build_run_id=b.id) AS remaining_items,
      (SELECT COUNT(*) FROM benchmark.comparisons c JOIN benchmark.matches m USING(item_key) WHERE m.build_run_id=b.id) AS comparison_records,
      (SELECT COUNT(*) FROM benchmark.archived_matches a WHERE json_valid(a.match_json) AND json_extract(a.match_json,'$.build_run_id')=b.id) AS archived_items,
      b.id=(SELECT MAX(id) FROM benchmark.build_runs) AS current
    FROM benchmark.build_runs b ${visibleBuilds} ORDER BY b.id DESC
  `
      : undefined,
    flyerGroups: hasBenchmark
      ? `
    SELECT i.last_seen_run_id AS id, COUNT(*) AS n FROM benchmark.comparisons c
    JOIN items i ON i.id=c.flyer_item_id JOIN flyers f ON f.id=i.flyer_id
    WHERE c.source_flyer_id=f.source_flyer_id AND c.source_item_id=i.source_item_id
    GROUP BY i.last_seen_run_id`
      : undefined,
    monthlyGroups:
      hasBenchmark && hasStatscan
        ? `
    WITH affected AS (SELECT DISTINCT p.ingest_run_id AS id,m.item_key
      FROM benchmark.comparisons c JOIN benchmark.matches m USING(item_key)
      JOIN statscan.prices p ON p.product_id=m.product_id
        AND p.geography_id=json_extract(c.payload,'$.geography_id')
        AND p.ref_month=json_extract(c.payload,'$.reference_month')
      WHERE json_valid(c.payload)
      UNION
      SELECT sole.id,m.item_key FROM benchmark.matches m JOIN (
        SELECT product_id,MIN(ingest_run_id) AS id FROM statscan.prices
        GROUP BY product_id HAVING COUNT(DISTINCT ingest_run_id)=1
      ) sole ON sole.product_id=m.product_id)
    SELECT a.id,COUNT(*) AS n FROM affected a JOIN benchmark.comparisons c USING(item_key)
    GROUP BY a.id`
        : undefined,
    monthlyHistory: hasStatscan
      ? `SELECT r.id,r.finished_at,r.rows_read,r.latest_month,
        (SELECT COUNT(*) FROM statscan.prices p WHERE p.ingest_run_id=r.id) AS remaining_records,
        (SELECT MIN(ref_month) FROM statscan.prices p WHERE p.ingest_run_id=r.id) AS first_month,
        (SELECT MAX(ref_month) FROM statscan.prices p WHERE p.ingest_run_id=r.id) AS last_month
        FROM statscan.ingest_runs r ORDER BY r.id DESC`
      : undefined,
    flyerHistory: `SELECT r.id,r.started_at,r.finished_at,r.status,r.items_written,r.error_count,
          (SELECT COUNT(*) FROM items i WHERE i.last_seen_run_id=r.id) AS remaining_items,
          (SELECT COUNT(*) FROM flyers f WHERE f.last_seen_run_id=r.id AND NOT EXISTS
            (SELECT 1 FROM items i WHERE i.flyer_id=f.id AND (i.last_seen_run_id IS NULL OR i.last_seen_run_id<>r.id))) AS remaining_flyers
          FROM fetch_runs r ORDER BY r.id DESC`,
  });
  // Another request may have reopened the attached source while SQL ran.
  db = getDb();
  const comparisonUpdates = hasBenchmark
    ? history.comparisonUpdates.map((row) => {
        const entry = row as Record<string, unknown>;
        return { ...entry, current: !!entry.current };
      })
    : [];
  // Fetch/import IDs already own the retained source rows. Group generated
  // comparisons by that provenance, even when matching finishes after fetching.
  const flyerGroups = new Map<number, number>(
    hasBenchmark
      ? (history.flyerGroups as { id: number; n: number }[]).map((r) => [
          r.id,
          r.n,
        ])
      : [],
  );
  const monthlyGroups = new Map<number, number>(
    hasBenchmark && hasStatscan
      ? (history.monthlyGroups as { id: number; n: number }[]).map((r) => [
          r.id,
          r.n,
        ])
      : [],
  );
  const flyerItems = (
    db.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number }
  ).n;
  const monthlyHistory = hasStatscan
    ? (
        history.monthlyHistory as NonNullable<
          NonNullable<DatasetStatus["overview"]>["monthlyUpdates"]
        >
      ).map((row) => ({
        ...row,
        dependent_comparisons: monthlyGroups.get(row.id) ?? 0,
      }))
    : [];
  const flyerHistory = history.flyerHistory.map((value) => {
    const row = value as NonNullable<
      DatasetStatus["overview"]
    >["flyerUpdates"][number];
    return {
      ...row,
      dependent_comparisons: flyerGroups.get(row.id) ?? 0,
    };
  });
  return {
    overview: {
      storageCleanupPending:
        read<{ pending: boolean }>(
          path.join(stateDir(), "storage-cleanup.json"),
        )?.pending === true,
      files: dataFiles(),
      flyerItems,
      monthlyRecords: hasStatscan
        ? (
            db.prepare("SELECT COUNT(*) AS n FROM statscan.prices").get() as {
              n: number;
            }
          ).n
        : 0,
      monthlyUpdates: monthlyHistory.slice(0, 8),
      comparisonUpdates: comparisonUpdates.slice(0, 8) as NonNullable<
        DatasetStatus["overview"]
      >["comparisonUpdates"],
      history: {
        flyers: flyerHistory,
        statscan: monthlyHistory,
        matcher: comparisonUpdates as NonNullable<
          NonNullable<DatasetStatus["overview"]>["comparisonUpdates"]
        >,
      },
      comparisonResults: hasBenchmark
        ? (db
            .prepare(
              "SELECT status,COUNT(*) AS records FROM benchmark.comparisons GROUP BY status ORDER BY status",
            )
            .all() as { status: string; records: number }[])
        : [],
      storage: [
        { id: "flyers", label: "Flyers", file: dbPath() },
        {
          id: "statscan",
          label: "Monthly averages",
          file: datasetPath("statscan"),
        },
        {
          id: "benchmark",
          label: "Price comparisons",
          file: datasetPath("benchmark"),
        },
      ].map(({ id, label, file }) => {
        let bytes: number | null = null;
        try {
          bytes = fs.statSync(/*turbopackIgnore: true*/ file).size;
          try {
            bytes += fs.statSync(/*turbopackIgnore: true*/ `${file}-wal`).size;
          } catch {
            /* A database without a WAL has no extra journal storage. */
          }
        } catch {
          /* Missing datasets have no measured storage. */
        }
        return { id, label, bytes };
      }),
      flyerUpdates: flyerHistory.slice(0, 8),
    },
    registry,
    datasets,
    flyers: run
      ? {
          ...run,
          rows: flyerItems,
        }
      : null,
    refresh: capabilities(),
    jobs,
    lastCheck,
  };
}
export function enqueue(
  dataset: string,
  force: boolean,
  postal?: string,
  analysisAction: "auto" | "start" | "resume" | "restart" = "auto",
  analysisItem?: { id: number; key: string },
  flyerIds?: string[],
  analysisSelection?: AnalysisSelection,
): Promise<Job> {
  if (analysisSelection !== undefined) {
    if (dataset !== "enrichment" || analysisItem)
      throw new RequestError(400, "Selection applies only to weekly analysis.");
    try {
      analysisSelection = parseAnalysisSelection(analysisSelection);
    } catch (error) {
      throw new RequestError(400, (error as Error).message);
    }
  }
  if (
    flyerIds !== undefined &&
    (dataset !== "flyers" || !validFlyerIds(flyerIds))
  )
    throw new RequestError(
      400,
      "Select at least one valid flyer. Flyer selection only applies to flyers.",
    );
  if (
    postal !== undefined &&
    (dataset !== "flyers" ||
      !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(
        postal,
      ))
  )
    throw new RequestError(400, "Enter a valid Canadian postal code.");
  if (
    dataset !== "enrichment" &&
    !DATASET_REGISTRY.some((entry) => entry.id === dataset)
  )
    throw new RequestError(404, "Unknown dataset.");
  const capability = capabilities();
  if (!capability.enabled) throw new RequestError(503, capability.reason);
  if (
    dataset === "flyers" &&
    !(postal ? capability.flyersPostal : capability.flyers)
  )
    throw new RequestError(
      503,
      "Flyer refresh requires explicit opt-in and a postal code or server-configured location.",
    );
  return new Promise((resolve, reject) => {
    const python = pythonExecutable();
    const args = [
      "-m",
      "grocery_pipeline",
      "enqueue",
      "--dataset",
      dataset,
      ...(force ? ["--force"] : []),
      ...(flyerIds
        ? [...new Set(flyerIds)].sort().flatMap((id) => ["--flyer-id", id])
        : []),
      ...(dataset === "enrichment"
        ? ["--analysis-action", analysisAction]
        : []),
      ...(analysisSelection
        ? ["--analysis-selection", JSON.stringify(analysisSelection)]
        : []),
      ...(analysisItem
        ? [
            "--analysis-item-id",
            String(analysisItem.id),
            "--analysis-item-key",
            analysisItem.key,
          ]
        : []),
    ];
    const child = spawn(/* turbopackIgnore: true */ python, args, {
      shell: false,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        FLYER_REFRESH_ENABLED: capability.flyersPostal ? "1" : "0",
        ...(postal ? { FLYER_LOCATIONS: postal } : {}),
        FLYER_DB: dbPath(),
        STATSCAN_DB: datasetPath("statscan"),
        BENCHMARK_DB: datasetPath("benchmark"),
        PIPELINE_STATE_DIR: stateDir(),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let errors = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new RequestError(
          503,
          "The pipeline could not enqueue a job. Check the server configuration.",
        ),
      );
    }, 15_000);
    child.stdout.on("data", (data: Buffer) => {
      output += data.toString();
      if (output.length > 65536) child.kill();
    });
    child.stderr.on("data", (data: Buffer) => {
      errors = (errors + data.toString()).slice(-8192);
    });
    child.on("error", () => {
      clearTimeout(timer);
      reject(
        new RequestError(503, "Python could not start. Check PIPELINE_PYTHON."),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        console.error("Pipeline enqueue failed", errors);
        reject(
          new RequestError(
            503,
            "The pipeline could not start. Check the server worker logs.",
          ),
        );
        return;
      }
      try {
        const job = JSON.parse(output) as Job;
        const safe = getJob(job.id);
        if (!safe) throw new Error("Missing job");
        resolve(safe);
      } catch {
        reject(
          new RequestError(503, "The worker returned an invalid job record."),
        );
      }
    });
  });
}
