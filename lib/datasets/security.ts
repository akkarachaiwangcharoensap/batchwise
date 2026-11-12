import { timingSafeEqual } from "node:crypto";
export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
export function refreshMode(): "disabled" | "local" | "token" {
  if (process.env.DATASET_REFRESH_ENABLED === "0") return "disabled";
  if (
    process.env.DATASET_REFRESH_TOKEN &&
    process.env.DATASET_REFRESH_ENABLED === "token"
  )
    return "token";
  // Only scripts/local-server.mjs sets this when it actually binds Next to loopback.
  if (
    process.env.PIPELINE_LOCAL_BOUND === "1" &&
    [undefined, "local"].includes(process.env.DATASET_REFRESH_ENABLED)
  )
    return "local";
  return "disabled";
}
export function authorize(req: Request): void {
  const mode = refreshMode();
  if (mode === "disabled")
    throw new RequestError(
      503,
      "Refresh is disabled. Start with npm run dev:local or configure token mode on a persistent Node host.",
    );
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? url.host;
  const publicUrl = new URL(`${url.protocol}//${host}`);
  const origin = req.headers.get("origin");
  if (origin && origin !== publicUrl.origin)
    throw new RequestError(403, "Cross-origin refresh is not allowed.");
  if (req.headers.get("sec-fetch-site") === "cross-site")
    throw new RequestError(403, "Cross-site refresh is not allowed.");
  if (mode === "local") {
    if (
      !["127.0.0.1", "localhost", "[::1]"].includes(publicUrl.hostname) ||
      req.headers.has("forwarded") ||
      (req.headers.has("x-forwarded-for") &&
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.headers.get("x-forwarded-for")!,
        ))
    )
      throw new RequestError(
        403,
        "Local refresh requires direct loopback access.",
      );
  } else {
    const expected = Buffer.from(`Bearer ${process.env.DATASET_REFRESH_TOKEN}`);
    const actual = Buffer.from(req.headers.get("authorization") ?? "");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw new RequestError(401, "A refresh token is required.");
  }
}
const attempts = new Map<string, number[]>();
export function rateLimit(
  key: string,
  options: { limit?: number; message?: string } = {},
): void {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= (options.limit ?? 5))
    throw new RequestError(
      429,
      options.message ?? "Too many refresh requests. Wait a minute and retry.",
      Math.max(1, Math.ceil((recent[0] + 60000 - now) / 1000)),
    );
  recent.push(now);
  attempts.set(key, recent);
}
