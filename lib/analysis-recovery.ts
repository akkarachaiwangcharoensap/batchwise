import { execFile } from "node:child_process";
import { dbPath, datasetPath } from "./db";
import { stateDir } from "./datasets/server";
import { pipelinePython } from "./pipeline-python";

export interface AnalysisRecovery {
  scope: "weekly" | "item";
  snapshot: string;
  item_id: number;
  key: string;
  status: string;
  fresh?: boolean;
  phase?: string | null;
  reason?: string | null;
  revision: string;
  clarification: string;
  applied_fields?: string[];
  clarified_fields?: string[];
  review?: string[];
  clarification_applied?: boolean;
  reference_query?: string | null;
  reference_result?: ClarificationReferenceResult;
}

export interface ClarificationReferenceResult {
  status: "pending" | "updated" | "confirmed" | "review" | "kept";
  source?: "statscan" | "custom";
  label?: string;
  product_id?: string;
  reason: string;
  job_id?: string;
}

export interface ClarificationReferenceMatch {
  status: "matched" | "no_match" | "ambiguous" | "unavailable" | "incompatible";
  product_id?: string;
  label?: string;
  generation?: string;
}

export function recoveryOperation(request: Record<string, unknown>): Promise<{
  recovery?: AnalysisRecovery;
  job?: { id: string };
  saved?: boolean;
  error?: string;
  status?: number;
  submission_revision?: string;
  reference_match?: ClarificationReferenceMatch;
}> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      /*turbopackIgnore: true*/ pipelinePython(),
      ["-m", "grocery_pipeline.enrichment.recovery"],
      {
        timeout: 15000,
        maxBuffer: 65536,
        env: {
          ...process.env,
          PYTHONUTF8: "1",
          FLYER_DB: dbPath(),
          STATSCAN_DB: datasetPath("statscan"),
          BENCHMARK_DB: datasetPath("benchmark"),
          PIPELINE_STATE_DIR: stateDir(),
        },
      },
      (error, stdout) => {
        if (error) return reject(error);
        try {
          resolve(JSON.parse(stdout));
        } catch (error) {
          reject(error);
        }
      },
    );
    child.stdin?.end(JSON.stringify(request));
  });
}
