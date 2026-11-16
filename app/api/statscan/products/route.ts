import { statscanCatalog } from "@/lib/statscan";
import { statscanResponse } from "@/lib/statscan-response";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return statscanResponse(() =>
    statscanCatalog(new URL(request.url).searchParams),
  );
}
