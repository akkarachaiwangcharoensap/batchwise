import { NextResponse } from "next/server";
import { RequestError } from "@/lib/datasets/security";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import {
  referenceHistory,
  removeReferenceHistory,
} from "@/lib/user-data/reference-history";
import { withRequestProfile } from "@/lib/user-data/reference-replacement";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

async function handle(
  req: Request,
  context: ItemActionContext,
  remove: boolean,
) {
  try {
    const item = await actionItem(context);
    const identity = item.product_correction?.identity;
    if (!identity)
      throw new RequestError(404, "This offer has no change history.");
    const body = remove ? await actionBody(req, ["key", "event"]) : null;
    if (body && body.key !== identity)
      throw new RequestError(
        409,
        "The source offer changed. Reload its history.",
      );
    const event = body?.event;
    if (
      remove &&
      (typeof event !== "string" ||
        !(
          /^(?:personal:(?:manual:)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(
            event,
          ) ||
          (/^through:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(
            event,
          ) &&
            Date.parse(event.slice(8)) <= Date.now())
        ))
    )
      throw new RequestError(400, "Invalid history selection.");
    const events = await withRequestProfile(req, (db, profile) =>
      remove
        ? removeReferenceHistory(db, profile, identity, event)
        : referenceHistory(db, profile, identity),
    );
    if (remove && !events)
      throw new RequestError(
        403,
        "Open your profile before editing its change history.",
      );
    return NextResponse.json({ events: events ?? [] }, { headers });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    console.error("Personal reference history request failed", error);
    return NextResponse.json(
      { error: "Could not access your reference history." },
      { status: 503, headers },
    );
  }
}

export function GET(req: Request, context: ItemActionContext) {
  return handle(req, context, false);
}

export function DELETE(req: Request, context: ItemActionContext) {
  return handle(req, context, true);
}
