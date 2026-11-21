import { execFile } from "node:child_process";
import { NextResponse } from "next/server";
import { dbPath } from "@/lib/db";
import { stateDir } from "@/lib/datasets/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { pipelinePython } from "@/lib/pipeline-python";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import { offerIdentity } from "@/lib/product-details";
import { getItem, productEditIdentity } from "@/lib/query";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function mutate(
  req: Request,
  context: ItemActionContext,
  writeDetails: boolean,
) {
  const headers = { "Cache-Control": "no-store" };
  try {
    authorize(req);
    rateLimit("product-details", { limit: 30 });
    const id = Number((await context.params).id);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new RequestError(400, "Invalid item.");
    const body = await actionBody(
      req,
      writeDetails ? ["key", "revision", "fields"] : ["key", "event"],
    );
    const row = productEditIdentity(id);
    if (!row) throw new RequestError(404, "This offer is no longer available.");
    if (body.key !== offerIdentity(row.key, row.price_key, row.source_hash))
      throw new RequestError(
        409,
        "The source offer changed. Reload before editing.",
      );

    let action: Record<string, unknown>;
    if (writeDetails) {
      if (
        typeof body.revision !== "string" ||
        !/^(?:[a-f0-9]{32})?$/.test(body.revision)
      )
        throw new RequestError(400, "Invalid product revision.");
      action = { action: "edit", revision: body.revision, fields: body.fields };
    } else {
      const event = body.event;
      if (typeof event !== "string")
        throw new RequestError(400, "Invalid history entry.");
      if (/^(?:[a-f0-9]{32}|(?:price|category)-[a-f0-9]{64})$/.test(event)) {
        const item = getItem(id);
        if (!item?.product_correction?.history?.some((row) => row.id === event))
          return NextResponse.json({ item }, { headers });
        action = { action: "delete", event_id: event };
      } else if (
        /^through:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(
          event,
        ) &&
        Date.parse(event.slice(8)) <= Date.now()
      ) {
        action = { action: "clear", through: event.slice(8) };
      } else throw new RequestError(400, "Invalid history selection.");
    }

    const result = await new Promise<{
      saved?: boolean;
      error?: string;
      status?: number;
    }>((resolve, reject) => {
      const child = execFile(
        /*turbopackIgnore: true*/ pipelinePython(),
        ["-m", "grocery_pipeline.product_details"],
        {
          timeout: 10000,
          maxBuffer: 65536,
          env: {
            ...process.env,
            PYTHONUTF8: "1",
            FLYER_DB: dbPath(),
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
      child.stdin?.end(JSON.stringify({ ...action, ...row, id }));
    });
    if (!result.saved)
      throw new RequestError(
        result.status ?? 503,
        result.error ?? "Could not save product changes.",
      );
    return NextResponse.json({ item: getItem(id) }, { headers });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    console.error("Product details action failed", error);
    return NextResponse.json(
      { error: "Could not save product changes. Reload and try again." },
      { status: 503, headers },
    );
  }
}

export function PATCH(req: Request, context: ItemActionContext) {
  return mutate(req, context, true);
}

export async function GET(_req: Request, context: ItemActionContext) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return NextResponse.json({ item: await actionItem(context) }, { headers });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    console.error("Product details could not be loaded", error);
    return NextResponse.json(
      { error: "Could not load product details. Try again." },
      { status: 503, headers },
    );
  }
}

export function DELETE(req: Request, context: ItemActionContext) {
  return mutate(req, context, false);
}
