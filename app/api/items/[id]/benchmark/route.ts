import { referenceArea } from "@/lib/reference-geography";
import { NextResponse } from "next/server";
import { getItem } from "@/lib/query";
import { lookupBenchmark } from "@/lib/benchmark-lookup";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const id = Number((await context.params).id);
    if (!Number.isSafeInteger(id) || id < 1)
      return NextResponse.json({ error: "Item not found." }, { status: 404 });
    const params = new URL(req.url).searchParams;
    const product = params.get("product");
    const area = params.get("province") ?? "";
    if (area && !referenceArea(area))
      return NextResponse.json(
        { error: "Unknown reference province." },
        { status: 400 },
      );
    if (product && product !== "none" && !/^\d{1,12}$/.test(product))
      return NextResponse.json(
        { error: "Invalid benchmark product." },
        { status: 400 },
      );
    const item = getItem(id, params.get("postal") ?? "", area);
    if (!item)
      return NextResponse.json({ error: "Item not found." }, { status: 404 });
    const lookup = lookupBenchmark(
      item,
      product === "none"
        ? null
        : (product ?? item.benchmark?.product_id ?? null),
      params.get("postal") ?? "",
      area,
    );
    if (!lookup)
      return NextResponse.json(
        {
          error:
            "Statistics Canada data is not loaded. Open Flyers & analysis → Sources & tools to update monthly averages.",
        },
        { status: 503 },
      );
    if (product && product !== "none" && !lookup.selected)
      return NextResponse.json(
        { error: "Benchmark product not found." },
        { status: 404 },
      );
    return NextResponse.json(lookup, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Benchmark lookup failed", error);
    return NextResponse.json(
      { error: "Benchmark lookup is unavailable. Please retry." },
      { status: 503 },
    );
  }
}
