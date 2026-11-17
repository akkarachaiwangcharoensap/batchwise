import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { getItem } from "@/lib/query";
import { dbPath, DbUnavailable } from "@/lib/db";
import { categorySeedPath } from "@/lib/category-overrides";
import { CATEGORIES } from "@/lib/categories";
import { pipelinePython } from "@/lib/pipeline-python";
import {
  authorize,
  rateLimit,
  refreshMode,
  RequestError,
} from "@/lib/datasets/security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
async function itemId(context: Context) {
  const id = Number((await context.params).id);
  if (!Number.isSafeInteger(id) || id < 1)
    throw new RequestError(400, "Invalid item.");
  return id;
}
function failure(error: unknown) {
  if (error instanceof RequestError)
    return NextResponse.json(
      {
        error:
          error.status === 503
            ? "Shared category editing is unavailable. Use the local launcher or configure protected remote editing."
            : error.message,
      },
      { status: error.status },
    );
  if (error instanceof DbUnavailable)
    return NextResponse.json({ error: error.message }, { status: 503 });
  console.error("Shared category editing failed", error);
  return NextResponse.json(
    { error: "The shared category could not be saved. Reload and try again." },
    { status: 503 },
  );
}
export async function GET(_req: Request, context: Context) {
  try {
    const item = getItem(await itemId(context));
    if (!item)
      throw new RequestError(404, "This flyer item is no longer available.");
    return NextResponse.json(
      { item, mode: refreshMode() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function PUT(req: Request, context: Context) {
  try {
    authorize(req);
    rateLimit("item-category");
    const id = await itemId(context);
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      throw new RequestError(400, "Use a JSON category correction.");
    const reader = req.body?.getReader();
    if (!reader) throw new RequestError(400, "Missing category correction.");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) {
        await reader.cancel();
        throw new RequestError(400, "Category correction is too large.");
      }
      chunks.push(value);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new RequestError(400, "Invalid category correction.");
    }
    const valid = (value: unknown) =>
      value === null || CATEGORIES.some((c) => c.key === value);
    if (
      !body ||
      Array.isArray(body) ||
      Object.keys(body).sort().join(",") !== "category,expected,key" ||
      typeof body.key !== "string" ||
      body.key.length > 4096 ||
      !valid(body.category) ||
      !valid(body.expected)
    )
      throw new RequestError(400, "Choose a valid category.");
    const result = await new Promise<{ error?: string; status?: number }>(
      (resolve, reject) => {
        const child = execFile(
          /* turbopackIgnore: true */ pipelinePython(),
          ["-m", "grocery_pipeline.categories"],
          {
            timeout: 10000,
            maxBuffer: 65536,
            env: {
              ...process.env,
              PYTHONUTF8: "1",
              FLYER_DB: dbPath(),
              FLYER_CATEGORY_OVERRIDES: categorySeedPath(),
            },
          },
          (error, stdout) => {
            if (error) {
              reject(error);
              return;
            }
            try {
              resolve(JSON.parse(stdout));
            } catch (e) {
              reject(e);
            }
          },
        );
        child.stdin?.end(JSON.stringify({ ...body, id }));
      },
    );
    if (result.error)
      return NextResponse.json(
        { error: result.error },
        { status: result.status ?? 503 },
      );
    console.info("Shared item category updated", {
      id,
      category: body.category,
    });
    return NextResponse.json(
      { item: getItem(id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
