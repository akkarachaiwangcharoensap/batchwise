import { NextResponse } from "next/server";
import { DbUnavailable } from "./db";
import { StatscanRequestError } from "./statscan";

export function statscanResponse(query: () => unknown) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return NextResponse.json(query(), { headers });
  } catch (error) {
    if (error instanceof StatscanRequestError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers },
      );
    if (error instanceof DbUnavailable)
      return NextResponse.json(
        { error: error.message, hint: error.hint },
        { status: 503, headers },
      );
    console.error("Statistics Canada lookup failed", error);
    return NextResponse.json(
      { error: "Statistics Canada lookup is unavailable. Please retry." },
      { status: 503, headers },
    );
  }
}
