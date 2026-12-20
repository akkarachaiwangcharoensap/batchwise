import { NextRequest, NextResponse } from "next/server";
import { DbUnavailable } from "@/lib/db";
import { parseFilters, runQuery } from "@/lib/query";
import { ProductSearchError } from "@/lib/product-search";
import Database from "better-sqlite3";
import fs from "node:fs";
import {
  knownProfile,
  PROFILE_COOKIE,
  userDbPath,
} from "@/lib/user-data/server";
import {
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "@/lib/custom-references";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: NextRequest) {
  try {
    const filters = parseFilters(req.nextUrl.searchParams);
    let custom: ReturnType<typeof parseCustomReferences> = [];
    if (filters.average !== "any" && fs.existsSync(userDbPath())) {
      const db = new Database(userDbPath(), {
        readonly: true,
        fileMustExist: true,
      });
      try {
        const id = knownProfile(db, req.cookies.get(PROFILE_COOKIE)?.value);
        const record = id
          ? (db
              .prepare(
                "SELECT value FROM user_records WHERE profile_id=? AND key=?",
              )
              .get(id, CUSTOM_REFERENCES_KEY) as
              { value: string | null } | undefined)
          : undefined;
        custom = parseCustomReferences(record?.value ?? null);
      } finally {
        db.close();
      }
    }
    return NextResponse.json(runQuery(filters, custom), {
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (e) {
    if (e instanceof ProductSearchError)
      return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof DbUnavailable) {
      return NextResponse.json(
        { error: e.message, hint: e.hint, ...(e.code ? { code: e.code } : {}) },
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
