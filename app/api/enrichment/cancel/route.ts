import { NextResponse } from "next/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { cancelEnrichment } from "@/lib/datasets/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    authorize(req);
    rateLimit("cancel-enrichment", { limit: 10 });
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader)
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 128) {
          await reader.cancel();
          throw new RequestError(400, "Invalid analysis job.");
        }
        chunks.push(part.value);
      }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new RequestError(400, "Expected an analysis job ID.");
    }
    if (
      !body ||
      Object.keys(body).join() !== "job_id" ||
      typeof body.job_id !== "string"
    )
      throw new RequestError(400, "Only an analysis job ID is accepted.");
    return NextResponse.json(cancelEnrichment(body.job_id), {
      status: 202,
      headers,
    });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    console.error("Analysis cancellation failed", error);
    return NextResponse.json(
      {
        error:
          "Could not request cancellation. Retry; the analysis may still be running.",
      },
      { status: 503, headers },
    );
  }
}
