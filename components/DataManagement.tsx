"use client";
import DisclosureTitle from "@/components/DisclosureTitle";

import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import WeeklyAnalysis from "./WeeklyAnalysis";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function DataManagement({
  browseFrom,
}: {
  browseFrom?: string;
}) {
  const control = useDatasetRefresh();
  return (
    <main className="settings-page data-management">
      <section className="hero">
        <h1>Manage data</h1>
        <p>
          Manage fetched data in groups. Deleting a group removes its retained
          records and dependent comparisons together, then reclaims database
          space. Browser watchlists and curated corrections stay saved.
        </p>
      </section>
      <details className="settings-section">
        <summary className="disclosure-trigger">
          <DisclosureTitle>Update flyer data</DisclosureTitle>
        </summary>
        <FlyerRefresh
          control={control}
          browseFrom={browseFrom}
          pagePath="/data"
        />
      </details>
      <WeeklyAnalysis />
      <DataPanel control={control} />
    </main>
  );
}
