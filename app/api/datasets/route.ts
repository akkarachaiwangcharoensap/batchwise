import { NextResponse } from "next/server";
import { getDatasetStatus } from "@/lib/datasets/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() {
  try {
    return NextResponse.json(getDatasetStatus(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Dataset status failed", error);
    return NextResponse.json(
      {
        error: "Dataset status is unavailable.",
        hint: "Check the flyer database configuration.",
      },
      { status: 503 },
    );
  }
}
