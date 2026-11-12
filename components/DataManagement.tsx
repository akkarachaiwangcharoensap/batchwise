"use client";
import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import { useDatasetRefresh } from "./useDatasetRefresh";

export default function DataManagement({
  browseFrom,
}: {
  browseFrom?: string;
}) {
  const control = useDatasetRefresh();
  return (
    <main className="settings-page">
      <section className="hero">
        <h1>Manage data</h1>
        <p>
          Manage all three datasets, recovery backups and source downloads.
          Changes apply to everyone using this server. Browser watchlists and
          curated seed files stay separate.
        </p>
      </section>
      <details className="settings-section">
        <summary>Update flyer data</summary>
        <FlyerRefresh
          control={control}
          browseFrom={browseFrom}
          pagePath="/data"
        />
      </details>
      <DataPanel control={control} />
    </main>
  );
}
