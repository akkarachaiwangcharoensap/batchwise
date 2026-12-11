import { NextResponse } from "next/server";
import { getDatasetStatus } from "@/lib/datasets/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let pending: ReturnType<typeof getDatasetStatus> | undefined;
export async function GET() {
  try {
    pending ??= getDatasetStatus().finally(() => {
      pending = undefined;
    });
    return NextResponse.json(await pending, {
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
