import { NextResponse } from "next/server";
import { analysisOverview } from "@/lib/analysis-overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
// Public source/result metadata only, like Browse. Evidence downloads stay protected.
let pending: ReturnType<typeof analysisOverview> | undefined;
export async function GET() {
  try {
    pending ??= analysisOverview().finally(() => {
      pending = undefined;
    });
    return NextResponse.json(await pending, { headers });
  } catch {
    return NextResponse.json(
      { error: "Couldn’t read stored offers and results. Try again." },
      { status: 503, headers },
    );
  }
}
