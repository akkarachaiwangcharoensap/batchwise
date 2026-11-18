import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import {
  actionBody,
  actionItem,
  type ItemActionContext,
} from "@/lib/item-action";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { pipelinePython } from "@/lib/pipeline-python";
import { dbPath } from "@/lib/db";
import { stateDir } from "@/lib/datasets/server";
import { categorySeedPath } from "@/lib/category-overrides";
import { priceSeedPath } from "@/lib/price-overrides";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request, context: ItemActionContext) {
  const headers = { "Cache-Control": "no-store" };
  try {
    authorize(req);
    const item = await actionItem(context);
    rateLimit(`item-activity:${item.item_id}`);
    const body = await actionBody(req, ["key"]);
    if (body.key !== item.category_key)
      throw new RequestError(
        409,
        "This offer changed. Reload it before clearing activity.",
      );
    const result = await new Promise<{
      cleared?: boolean;
      error?: string;
      status?: number;
    }>((resolve, reject) => {
      const child = execFile(
        /*turbopackIgnore: true*/ pipelinePython(),
        ["-m", "grocery_pipeline.enrichment.activity"],
        {
          timeout: 10000,
          maxBuffer: 65536,
          env: {
            ...process.env,
            PYTHONUTF8: "1",
            FLYER_DB: dbPath(),
            PIPELINE_STATE_DIR: stateDir(),
            FLYER_CATEGORY_OVERRIDES: categorySeedPath(),
            FLYER_PRICE_OVERRIDES: priceSeedPath(),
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
      child.stdin?.end(JSON.stringify({ id: item.item_id, key: body.key }));
    });
    if (result.error)
      throw new RequestError(result.status ?? 503, result.error);
    if (!result.cleared) throw new Error("Invalid activity response");
    return NextResponse.json(
      { cleared: true, item: await actionItem(context) },
      { headers },
    );
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    console.error("Item activity clear failed", error);
    return NextResponse.json(
      { error: "Activity could not be cleared. Reload and try again." },
      { status: 503, headers },
    );
  }
}
