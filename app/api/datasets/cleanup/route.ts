import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { dbPath, datasetPath } from "@/lib/db";
import { categorySeedPath } from "@/lib/category-overrides";
import { priceSeedPath } from "@/lib/price-overrides";
import { getDatasetStatus, stateDir } from "@/lib/datasets/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { pipelinePython } from "@/lib/pipeline-python";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    authorize(req);
    const reader = req.body?.getReader();
    if (!reader) throw new RequestError(400, "Choose cleanup options first.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        throw new RequestError(400, "Cleanup request is too large.");
      }
      chunks.push(part.value);
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new RequestError(400, "Use a JSON cleanup request.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new RequestError(400, "Choose an update to remove.");
    const fingerprintValid =
      "fingerprint" in body &&
      (body.fingerprint === null ||
        (typeof body.fingerprint === "string" &&
          /^[a-f0-9]{64}$/.test(body.fingerprint)));
    const validTarget = (
      value: unknown,
    ): value is { dataset: "flyers" | "matcher" | "statscan"; id: number } => {
      if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
      const entry = value as Record<string, unknown>;
      return (
        Object.keys(entry).sort().join(",") === "dataset,id" &&
        ["flyers", "matcher", "statscan"].includes(entry.dataset as string) &&
        Number.isSafeInteger(entry.id) &&
        Number(entry.id) > 0
      );
    };
    const single =
      Object.keys(body).sort().join(",") === "fingerprint,target" &&
      "target" in body;
    const batch =
      Object.keys(body).sort().join(",") === "fingerprint,targets" &&
      "targets" in body;
    const payload = body as Record<string, unknown>;
    const compaction =
      Object.keys(payload).join(",") === "compact" &&
      ["flyers", "matcher", "statscan"].includes(payload.compact as string);
    const clearing =
      Object.keys(payload).sort().join(",") === "clear,fingerprint" &&
      ["flyers", "matcher", "statscan"].includes(payload.clear as string);
    const fileSelection = payload.files as Record<string, unknown> | null;
    const fileAction =
      Object.keys(payload).sort().join(",") === "files,fingerprint" &&
      !!fileSelection &&
      typeof fileSelection === "object" &&
      !Array.isArray(fileSelection) &&
      ["backups", "downloads"].includes(fileSelection.kind as string) &&
      ((Object.keys(fileSelection).sort().join(",") === "all,kind" &&
        fileSelection.all === true) ||
        (Object.keys(fileSelection).sort().join(",") === "ids,kind" &&
          Array.isArray(fileSelection.ids) &&
          fileSelection.ids.length > 0 &&
          fileSelection.ids.length <= 100 &&
          fileSelection.ids.every(
            (value) => typeof value === "string" && value.length <= 200,
          ) &&
          new Set(fileSelection.ids).size === fileSelection.ids.length));
    const targets: unknown = single
      ? payload.target
      : batch
        ? payload.targets
        : null;
    const list = single ? [targets] : targets;
    const selectionValid =
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 100 &&
      list.every(validTarget) &&
      list.every((entry) => entry.dataset === list[0].dataset) &&
      new Set(list.map((entry) => entry.id)).size === list.length;
    const targeted = single || batch;
    const legacyValid =
      Object.keys(body).sort().join(",") === "expiredDays,fingerprint" &&
      "expiredDays" in body &&
      [null, 30, 90, 180, 365].includes(body.expiredDays as number | null);
    if (
      !compaction &&
      (!fingerprintValid ||
        !(fileAction || clearing || (targeted ? selectionValid : legacyValid)))
    )
      throw new RequestError(
        400,
        "Select up to 100 unique updates from one dataset and review again.",
      );
    if (compaction) {
      rateLimit(`data-compaction:${payload.compact}`, {
        limit: 60,
        message: "Too many storage cleanup requests. Wait a minute and retry.",
      });
    } else if (targeted || clearing || fileAction) {
      const preview = "fingerprint" in body && body.fingerprint === null;
      rateLimit(
        `data-removal:${fileAction ? `files:${fileSelection!.kind}` : clearing ? payload.clear : (list as { dataset: string }[])[0].dataset}:${preview ? "preview" : "confirm"}`,
        {
          limit: preview ? 120 : 60,
          message: "Too many data deletion requests. Wait a minute and retry.",
        },
      );
    } else rateLimit("flyer-cleanup");
    const status = getDatasetStatus();
    if (status.jobs.some((job) => ["queued", "running"].includes(job.status)))
      throw new RequestError(
        409,
        "A data update is running. Wait for it to finish and preview again.",
      );
    const result = await new Promise<{
      error?: string;
      status?: number;
      removed?: boolean;
      totalItems?: number;
      items?: number;
      entries?: number;
      removedFiles?: number;
      compacted?: boolean;
    }>((resolve, reject) => {
      const child = execFile(
        pipelinePython(),
        [
          "-m",
          targeted || compaction || clearing || fileAction
            ? "grocery_pipeline.data_removal"
            : "grocery_pipeline.flyer_cleanup",
        ],
        {
          timeout: 180000,
          maxBuffer: 65536,
          env: {
            ...process.env,
            PYTHONUTF8: "1",
            FLYER_DB: dbPath(),
            STATSCAN_DB: datasetPath("statscan"),
            BENCHMARK_DB: datasetPath("benchmark"),
            PIPELINE_STATE_DIR: stateDir(),
            PIPELINE_RAW_DIR: process.env.PIPELINE_RAW_DIR || "data/raw",
            FLYER_CATEGORY_OVERRIDES: categorySeedPath(),
            FLYER_PRICE_OVERRIDES: priceSeedPath(),
          },
        },
        (error, stdout) => {
          if (error) {
            reject(error);
            return;
          }
          try {
            resolve(JSON.parse(stdout));
          } catch (error) {
            reject(error);
          }
        },
      );
      child.stdin?.end(JSON.stringify(body));
    });
    if (result.error)
      return NextResponse.json(
        { error: result.error },
        { status: result.status ?? 503 },
      );
    if (result.removed || result.compacted)
      console.info("Data maintenance completed", {
        dataset:
          payload.compact ??
          payload.clear ??
          fileSelection?.kind ??
          (Array.isArray(list) ? list[0]?.dataset : "flyers"),
        entries: result.entries,
        removedFiles: result.removedFiles,
        removedItems: result.items ?? result.totalItems,
      });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        {
          status: error.status,
          headers: error.retryAfter
            ? { "Retry-After": String(error.retryAfter) }
            : undefined,
        },
      );
    console.error("Data maintenance failed", error);
    return NextResponse.json(
      {
        error:
          "Cleanup could not finish. Preview again to check the current data.",
      },
      { status: 503 },
    );
  }
}
