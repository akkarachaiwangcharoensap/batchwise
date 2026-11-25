import { parseAnalysisSelection } from "@/lib/analysis-selection";
import { NextResponse } from "next/server";
import { enrichmentDownload, enrichmentStatus } from "@/lib/enrichment";
import { enqueue } from "@/lib/datasets/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

function failure(error: unknown) {
  if (error instanceof RequestError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers },
    );
  console.error("Weekly enrichment request failed", error);
  return NextResponse.json(
    { error: "Weekly analysis is unavailable. Check the server worker log." },
    { status: 500, headers },
  );
}

export async function GET(req: Request) {
  try {
    const download = new URL(req.url).searchParams.get("download");
    if (download === "results" || download === "evidence") {
      authorize(req);
      return new Response(enrichmentDownload(download === "evidence"), {
        headers: {
          ...headers,
          "Content-Type": "application/json",
          "Content-Disposition":
            'attachment; filename="weekly-flyer-analysis.json"',
        },
      });
    }
    return NextResponse.json(enrichmentStatus(), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    authorize(req);
    rateLimit("enrichment");
    // Accept bounded source IDs/categories, never URLs, paths or model settings.
    const reader = req.body?.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 65536) {
          await reader.cancel();
          throw new RequestError(400, "The analysis selection is too large.");
        }
        chunks.push(part.value);
      }
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8").trim() || "{}");
    } catch {
      throw new RequestError(400, "Expected a JSON analysis action.");
    }
    if (
      !body ||
      Array.isArray(body) ||
      typeof body !== "object" ||
      Object.keys(body).some((key) => !["action", "selection"].includes(key)) ||
      (body.action !== undefined &&
        !["start", "resume", "restart"].includes(body.action))
    )
      throw new RequestError(
        400,
        "Only start, resume or restart actions are accepted.",
      );
    let selection;
    if (body.selection !== undefined) {
      if (!["start", "restart"].includes(body.action))
        throw new RequestError(
          400,
          "Resume uses the original saved selection. Start Analysis to change it.",
        );
      try {
        selection = parseAnalysisSelection(body.selection);
      } catch (error) {
        throw new RequestError(400, (error as Error).message);
      }
    }
    const status = enrichmentStatus();
    if (!status.enabled) throw new RequestError(503, status.reason);
    if (
      ["start", "restart"].includes(body.action) &&
      status.job &&
      ["queued", "running"].includes(status.job.status)
    )
      throw new RequestError(
        409,
        "Cancel the running analysis and wait for it to stop before starting over.",
      );
    return NextResponse.json(
      await enqueue(
        "enrichment",
        false,
        undefined,
        body.action ?? "auto",
        undefined,
        undefined,
        selection,
      ),
      {
        status: 202,
        headers,
      },
    );
  } catch (error) {
    return failure(error);
  }
}
