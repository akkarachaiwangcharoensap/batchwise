import type { Metadata } from "next";
import { Suspense } from "react";
import StatscanExplorer from "@/components/StatscanExplorer";

export const metadata: Metadata = {
  title: "Statistics Canada price trends",
  description:
    "Search published monthly retail prices by product and geography.",
};
export default function TrendsPage() {
  return (
    <Suspense
      fallback={
        <main className="boot" role="status">
          Loading price trends…
        </main>
      }
    >
      <StatscanExplorer />
    </Suspense>
  );
}
