import { NextRequest, NextResponse } from "next/server";
import { cartSnapshot } from "@/lib/query";
import { DbUnavailable } from "@/lib/db";
import { referenceArea } from "@/lib/reference-geography";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams,
    raw = sp.get("ids") ?? "";
  const ids = raw ? raw.split(",").map(Number) : [];
  const postal = (sp.get("postal") ?? "").replace(/\s/g, "").toUpperCase();
  const province = sp.get("province") ?? "";
  if (
    ids.length > 100 ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    !/^(?:[A-Z]\d[A-Z]\d[A-Z]\d)?$/.test(postal) ||
    (province !== "" && !referenceArea(province))
  )
    return NextResponse.json(
      { error: "Invalid cart lookup." },
      { status: 400 },
    );
  try {
    return NextResponse.json(
      cartSnapshot([...new Set(ids)], postal, province),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof DbUnavailable)
      return NextResponse.json({ error: e.message }, { status: 503 });
    console.error("Cart lookup failed", e);
    return NextResponse.json(
      { error: "Could not update cart prices." },
      { status: 500 },
    );
  }
}
