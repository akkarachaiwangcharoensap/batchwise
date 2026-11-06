import { NextResponse } from "next/server";
import { getJob } from "@/lib/datasets/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const job = getJob((await context.params).id);
  return job
    ? NextResponse.json(job, { headers: { "Cache-Control": "no-store" } })
    : NextResponse.json({ error: "Job not found." }, { status: 404 });
}
