import { Worker } from "node:worker_threads";
import path from "node:path";
import { dbPath, datasetPath } from "../db";

/** Run history scans on a disposable read-only connection, away from HTTP controls. */
export function readDatasetQueries<
  T extends Record<string, string | undefined>,
>(queries: T): Promise<Record<keyof T, Record<string, unknown>[]>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      /* turbopackIgnore: true */ path.resolve(
        "scripts/dataset-status-worker.mjs",
      ),
      {
        workerData: {
          flyer: dbPath(),
          statscan: datasetPath("statscan"),
          benchmark: datasetPath("benchmark"),
          queries,
        },
      },
    );
    let received = false;
    const timeout = setTimeout(() => {
      void worker.terminate();
      reject(new Error("Dataset history query timed out."));
    }, 30_000);
    worker.once("message", (result) => {
      received = true;
      resolve(result);
    });
    worker.once("error", reject);
    worker.once("exit", (code) => {
      clearTimeout(timeout);
      if (code !== 0 || !received)
        reject(new Error("Dataset history worker stopped."));
    });
  });
}
