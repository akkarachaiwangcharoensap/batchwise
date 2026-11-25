import { NextResponse } from "next/server";
import { authorize, rateLimit, RequestError } from "@/lib/datasets/security";
import { discoverFlyers } from "@/lib/datasets/flyer-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    authorize(req);
    rateLimit("flyer-catalog");
    // Postal is bounded independently of body size; discovery accepts no URLs or IDs.
    const url = new URL(req.url);
    if (
      [...url.searchParams.keys()].some((key) => key !== "postal") ||
      url.searchParams.getAll("postal").length > 1
    )
      throw new RequestError(400, "Only a flyer postal code is accepted.");
    const catalog = await discoverFlyers(
      url.searchParams.get("postal") ?? undefined,
    );
    return NextResponse.json(catalog, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof RequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    console.error("Flyer discovery failed", error);
    return NextResponse.json(
      { error: "Available flyers could not be loaded." },
      { status: 503 },
    );
  }
}
