import { NextResponse } from "next/server";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import { analysisIneligibility } from "@/lib/analysis-eligibility";
import { enrichmentStatus } from "@/lib/enrichment";
import { enqueue } from "@/lib/datasets/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { referenceArea } from "@/lib/reference-geography";
import { recoverReferenceHistory } from "@/lib/user-data/reference-history";
import {
  prepareReferenceReplacement,
  referenceReplacementStatus,
  saveReferenceReplacement,
  withRequestProfile,
} from "@/lib/user-data/reference-replacement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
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
export async function GET(req: Request, context: ItemActionContext) {
  try {
    const item = await actionItem(context);
    const status = enrichmentStatus(item.item_id);
    return NextResponse.json(
      {
        ...status,
        item,
        ineligibleReason: analysisIneligibility(item),
        referenceReplacement: await withRequestProfile(req, (db, profile) =>
          referenceReplacementStatus(db, profile, item.item_id, status.job?.id),
        ),
      },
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
    const body = await actionBody(
      req,
      ["action", "key"],
      ["postal", "province", "restoreRemovedReference"],
    );
    const postal = body.postal ?? "";
    const province = body.province ?? "";
    if (
      typeof postal !== "string" ||
      (postal && !/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal)) ||
      typeof province !== "string" ||
      (province && !referenceArea(province))
    )
      throw new RequestError(400, "Choose a valid reference area.");
    if (!["restart", "resume"].includes(body.action))
      throw new RequestError(400, "Choose analyze or resume.");
    if (
      "restoreRemovedReference" in body &&
      typeof body.restoreRemovedReference !== "boolean"
    )
      throw new RequestError(400, "Invalid reference setting.");
    if (body.key !== item.category_key)
      throw new RequestError(
        409,
        "This offer changed. Reload it before analyzing.",
      );
    const reason = analysisIneligibility(item);
    if (reason) throw new RequestError(409, reason);
    rateLimit(`item-analysis:${item.item_id}`);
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
    const intent =
      "province" in body || "postal" in body || body.restoreRemovedReference
        ? await withRequestProfile(req, (db, profile) =>
            prepareReferenceReplacement(db, profile, item, postal, province),
          )
        : undefined;
    const job = await enqueue("enrichment", false, undefined, body.action, {
      id: item.item_id,
      key: item.category_key!,
    });
    let referenceReplacement;
    let referenceReplacementUnavailable;
    if (intent) {
      try {
        referenceReplacement = await withRequestProfile(
          req,
          async (db, profile) => {
            await recoverReferenceHistory(db, profile, intent.offer_identity);
            saveReferenceReplacement(db, profile, intent, job.id);
            return referenceReplacementStatus(db, profile, item.item_id);
          },
        );
        referenceReplacementUnavailable = !referenceReplacement;
      } catch (error) {
        console.error("Could not schedule saved reference replacement", error);
        referenceReplacementUnavailable = true;
      }
    }
    return NextResponse.json(
      {
        ...job,
        referenceReplacement,
        referenceReplacementUnavailable,
        referenceRestored: body.restoreRemovedReference ? false : undefined,
        referenceRestorationPending:
          !!body.restoreRemovedReference && !!referenceReplacement,
      },
      { status: 202, headers },
    );
  } catch (error) {
    return failure(error);
  }
}
