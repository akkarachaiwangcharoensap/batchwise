import { NextRequest, NextResponse } from "next/server";
import {
  knownProfile,
  newProfile,
  openUserDb,
  PROFILE_COOKIE,
  profileHash,
  readUserData,
  UserDataError,
  writeUserData,
} from "@/lib/user-data/server";
import { reconcileReferenceReplacements } from "@/lib/user-data/reference-replacement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

function sameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  const expected = `${req.nextUrl.protocol}//${req.headers.get("host") ?? req.nextUrl.host}`;
  if (
    (origin && origin !== expected) ||
    ["cross-site", "same-site"].includes(
      req.headers.get("sec-fetch-site") ?? "",
    )
  )
    throw new UserDataError(403, "Personal data requires same-origin access.");
}
async function handle(req: NextRequest, mode: "read" | "write" | "migrate") {
  let db: ReturnType<typeof openUserDb> | undefined;
  try {
    sameOrigin(req);
    let changes: unknown;
    if (mode !== "read") {
      if (
        req.headers.get("content-type")?.split(";")[0].trim() !==
        "application/json"
      )
        throw new UserDataError(415, "Send personal data as JSON.");
      const reader = req.body?.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 8_000_000) {
            await reader.cancel();
            throw new UserDataError(413, "Personal data request is too large.");
          }
          chunks.push(value);
        }
      try {
        changes = JSON.parse(Buffer.concat(chunks).toString("utf8")).changes;
      } catch {
        throw new UserDataError(400, "Invalid JSON body.");
      }
    }
    db = openUserDb();
    let token = req.cookies.get(PROFILE_COOKIE)?.value;
    let id = knownProfile(db, token);
    if (!id) {
      if (mode !== "read")
        throw new UserDataError(
          401,
          "Your profile session is missing. Reload to connect to your saved data.",
        );
      token = newProfile(db);
      id = profileHash(token);
    }
    if (mode === "read") {
      try {
        await reconcileReferenceReplacements(db, id);
      } catch (error) {
        console.error("Could not reconcile saved reference replacement", error);
      }
    }
    const scopedEdits =
      mode === "write" && Array.isArray(changes) && changes.length <= 1000
        ? changes.filter((entry) => entry && Object.hasOwn(entry, "itemEdit"))
        : [];
    const recordItemEdit = scopedEdits.length
      ? (await import("@/lib/user-data/item-edits")).itemEditRecorder(
          db,
          id,
          scopedEdits,
        )
      : undefined;
    const snapshot =
      mode === "read"
        ? readUserData(db, id)
        : writeUserData(db, id, changes, mode === "migrate", recordItemEdit);
    const response = NextResponse.json(snapshot, { headers: HEADERS });
    response.cookies.set(PROFILE_COOKIE, token!, {
      httpOnly: true,
      sameSite: "strict",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    if (error instanceof UserDataError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: HEADERS },
      );
    console.error("Personal data unavailable", error);
    return NextResponse.json(
      {
        error:
          "Personal data could not be saved or loaded. Check the server database and retry.",
      },
      { status: 503, headers: HEADERS },
    );
  } finally {
    db?.close();
  }
}
export function GET(req: NextRequest) {
  return handle(req, "read");
}
export function PATCH(req: NextRequest) {
  return handle(req, "write");
}
export function POST(req: NextRequest) {
  return handle(req, "migrate");
}
