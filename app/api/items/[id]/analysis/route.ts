import { NextResponse } from "next/server";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import { enrichmentStatus } from "@/lib/enrichment";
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
  console.error("Item analysis request failed", error);
  return NextResponse.json(
    { error: "Item analysis is unavailable. Reload and try again." },
    { status: 503, headers },
  );
}
export async function GET(_req: Request, context: ItemActionContext) {
  try {
    const item = await actionItem(context);
    return NextResponse.json(
      { ...enrichmentStatus(item.item_id), item },
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: Request, context: ItemActionContext) {
  try {
    authorize(req);
    const item = await actionItem(context);
    rateLimit(`item-analysis:${item.item_id}`);
    const body = await actionBody(req, ["action", "key"]);
    if (!["restart", "resume"].includes(body.action))
      throw new RequestError(400, "Choose analyze or resume.");
    if (body.key !== item.category_key)
      throw new RequestError(
        409,
        "This offer changed. Reload it before analyzing.",
      );
    if (item.category !== "produce")
      throw new RequestError(
        409,
        "AI analysis is available for Produce items only.",
      );
    const status = enrichmentStatus(item.item_id);
    if (
      status.blocking_href ||
      (status.job && ["queued", "running"].includes(status.job.status))
    )
      throw new RequestError(
        409,
        "An analysis is running. Wait for it to finish or cancel it first.",
      );
    if (!status.enabled) throw new RequestError(503, status.reason);
    return NextResponse.json(
      await enqueue("enrichment", false, undefined, body.action, {
        id: item.item_id,
        key: item.category_key!,
      }),
      { status: 202, headers },
    );
  } catch (error) {
    return failure(error);
  }
}
