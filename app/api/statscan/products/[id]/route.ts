import { statscanSeries } from "@/lib/statscan";
import { statscanResponse } from "@/lib/statscan-response";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return statscanResponse(() =>
    statscanSeries(id, new URL(request.url).searchParams.get("geography")),
  );
}
