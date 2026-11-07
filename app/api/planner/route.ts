import { NextResponse } from "next/server";
import { DbUnavailable } from "@/lib/db";
import { plannerOffers, type PlannerSearch } from "@/lib/query";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    const reader = req.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader)
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 20000) {
          await reader.cancel();
          return NextResponse.json(
            { error: "Too many planner queries." },
            { status: 413 },
          );
        }
        chunks.push(part.value);
      }
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = JSON.parse(raw);
    if (
      !body ||
      typeof body !== "object" ||
      !Array.isArray(body.requests) ||
      body.requests.length > 40 ||
      !Array.isArray(body.ids) ||
      body.ids.length > 100 ||
      !body.ids.every(
        (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0,
      ) ||
      typeof body.postal !== "string" ||
      !/^(?:[A-Z]\d[A-Z]\d[A-Z]\d)?$/.test(body.postal)
    )
      return NextResponse.json(
        { error: "Invalid planner request." },
        { status: 400 },
      );
    for (const r of body.requests)
      if (
        !r ||
        typeof r.key !== "string" ||
        r.key.length > 100 ||
        !/^[a-zA-Z0-9_-]+$/.test(r.key) ||
        ["__proto__", "constructor", "prototype"].includes(r.key) ||
        typeof r.query !== "string" ||
        !r.query.trim() ||
        r.query.length > 100 ||
        !["product", "brand", "category"].includes(r.kind) ||
        typeof r.store !== "string" ||
        r.store.length > 200
      )
        return NextResponse.json(
          { error: "Invalid deal search." },
          { status: 400 },
        );
    return NextResponse.json(
      plannerOffers(body.requests as PlannerSearch[], body.ids, body.postal),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof DbUnavailable)
      return NextResponse.json({ error: e.message }, { status: 503 });
    if (e instanceof SyntaxError)
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    console.error("Planner lookup failed", e);
    return NextResponse.json(
      { error: "Could not check current flyer prices." },
      { status: 500 },
    );
  }
}
