import { NextResponse } from "next/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { enqueue } from "@/lib/datasets/server";
import { validFlyerIds } from "@/lib/flyer-selection";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(
  req: Request,
  context: { params: Promise<{ dataset: string }> },
) {
  try {
    authorize(req);
    rateLimit("refresh");
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 300000) {
          await reader.cancel();
          throw new RequestError(400, "Request body is too large.");
        }
        chunks.push(part.value);
      }
    }
    const text = Buffer.concat(chunks).toString("utf8");
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      throw new RequestError(400, "Expected JSON.");
    }
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some(
        (key) => !["force", "postal", "flyerIds"].includes(key),
      ) ||
      ("force" in body && typeof body.force !== "boolean") ||
      ("postal" in body && typeof body.postal !== "string") ||
      ("flyerIds" in body && !validFlyerIds(body.flyerIds))
    )
      throw new RequestError(
        400,
        "Expected force, an optional flyer postal code, and a nonempty flyerIds list (maximum 2000).",
      );
    const { dataset } = await context.params;
    const job = await enqueue(
      dataset,
      "force" in body && body.force === true,
      "postal" in body ? (body.postal as string) : undefined,
      "auto",
      undefined,
      "flyerIds" in body ? (body.flyerIds as string[]) : undefined,
    );
    return NextResponse.json(job, {
      status: 202,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    console.error("Dataset refresh failed", error);
    return NextResponse.json(
      { error: "Refresh could not start." },
      { status: 500 },
    );
  }
}
