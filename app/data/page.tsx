import type { Metadata } from "next";
import DataManagement from "@/components/DataManagement";
export const metadata: Metadata = { title: "Flyers & analysis" };
export default async function DataPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; tab?: string }>;
}) {
  const { from, tab } = await searchParams;
  const browseFrom =
    typeof from === "string" && (from === "/" || from.startsWith("/?"))
      ? from
      : undefined;
  return <DataManagement browseFrom={browseFrom} initialTab={tab} />;
}
