import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { dbPath, datasetPath, getDb } from "../db";
import { datasetMeta } from "../benchmark";
import type { DatasetStatus, Job } from "../types";
import { RequestError, refreshMode } from "./security";
import { DATASET_REGISTRY } from "./registry";

function pythonExecutable(): string {
  return process.env.PIPELINE_PYTHON || ".venv/bin/python";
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
export function getJob(id: string): Job | null {
  if (!UUID.test(id)) return null;
  const job = read<
    Job & {
      pid?: number;
      result?: { flyer_status?: string; matching_error?: string };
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
  // Do not disclose paths, worker PIDs, tracebacks or result internals through status routes.
  return {
    id: job.id,
    dataset: job.dataset,
    status: job.status,
    stage: job.stage,
    message:
      job.status === "failed"
        ? job.dataset === "flyers"
          ? job.result?.flyer_status
            ? "Flyers were saved, but price matching failed. Re-run matching from Data."
            : "Flyer ingestion did not finish. Some offers may have updated; retry the refresh."
          : "Refresh failed. Previous data is retained. Check CLI status and the server worker log, then retry."
        : job.message,
    started_at: job.started_at,
    finished_at: job.finished_at,
    ...(job.dataset === "flyers"
      ? {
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
    fs.accessSync(
      /* turbopackIgnore: true */ path.dirname(stateDir()),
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
    flyers:
      process.env.FLYER_REFRESH_ENABLED === "1" &&
      !!process.env.FLYER_LOCATIONS,
  };
}
export function getDatasetStatus(): DatasetStatus {
  const db = getDb();
  const run = db
    .prepare(
      "SELECT finished_at,status FROM fetch_runs ORDER BY id DESC LIMIT 1",
    )
    .get() as { finished_at: string | null; status: string } | undefined;
  const jobs = DATASET_REGISTRY.flatMap(({ id: name }) => {
    const active = read<{ id: string }>(
      path.join(stateDir(), `${name}.active.json`),
    );
    const job = active ? getJob(active.id) : null;
    return job ? [job] : [];
  });
  const datasets = datasetMeta();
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
  return {
    overview: {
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
      flyerUpdates: db
        .prepare(
          "SELECT id,started_at,finished_at,status,items_written,error_count FROM fetch_runs ORDER BY id DESC LIMIT 8",
        )
        .all() as NonNullable<DatasetStatus["overview"]>["flyerUpdates"],
    },
    registry,
    datasets,
    flyers: run
      ? {
          ...run,
          rows: (
            db.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number }
          ).n,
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
): Promise<Job> {
  if (
    postal !== undefined &&
    (dataset !== "flyers" ||
      !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(
        postal,
      ))
  )
    throw new RequestError(400, "Enter a valid Canadian postal code.");
  if (!DATASET_REGISTRY.some((entry) => entry.id === dataset))
    throw new RequestError(404, "Unknown dataset.");
  const capability = capabilities();
  if (!capability.enabled) throw new RequestError(503, capability.reason);
  if (dataset === "flyers" && !capability.flyers)
    throw new RequestError(
      503,
      "Flyer refresh requires server-owned locations and explicit opt-in.",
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
    ];
    const child = spawn(/* turbopackIgnore: true */ python, args, {
      shell: false,
      env: {
        ...process.env,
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
