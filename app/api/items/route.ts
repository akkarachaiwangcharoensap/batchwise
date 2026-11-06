import { NextRequest, NextResponse } from "next/server";
import { DbUnavailable } from "@/lib/db";
import { parseFilters, runQuery } from "@/lib/query";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: NextRequest) {
  try {
    return NextResponse.json(runQuery(parseFilters(req.nextUrl.searchParams)));
  } catch (e) {
    if (e instanceof DbUnavailable) {
      return NextResponse.json(
        { error: e.message, hint: e.hint },
        { status: 503 },
      );
    }
    console.error("flyer query failed:", e);
    return NextResponse.json(
      { error: "The flyer database could not be read." },
      { status: 500 },
    );
  }
}
