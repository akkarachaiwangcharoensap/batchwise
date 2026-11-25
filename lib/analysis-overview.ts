import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dbPath } from "./db";
import { stateDir } from "./datasets/server";
import { pipelinePython } from "./pipeline-python";
import type { AnalysisOverview } from "./analysis-presentation";

export async function analysisOverview(): Promise<AnalysisOverview> {
  const { stdout } = await promisify(execFile)(
    pipelinePython(),
    ["-m", "grocery_pipeline.enrichment.overview"],
    {
      env: {
        ...process.env,
        FLYER_DB: dbPath(),
        PIPELINE_STATE_DIR: stateDir(),
        PYTHONUTF8: "1",
      },
      timeout: 15000,
      maxBuffer: 8_000_000,
    },
  );
  return JSON.parse(stdout);
}
