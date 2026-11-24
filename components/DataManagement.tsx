"use client";
import PageHeader from "./ui/PageHeader";
import Icon from "./ui/Icon";
import Link from "next/link";
import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import WeeklyAnalysis from "./WeeklyAnalysis";
import { useDatasetRefresh } from "./useDatasetRefresh";
import { useBrowseContext } from "./useBrowseContext";

export default function DataManagement({
  browseFrom,
}: {
  browseFrom?: string;
}) {
  const control = useDatasetRefresh();
  const [browseTo] = useBrowseContext(browseFrom);
  const datasetRunning =
    control.busy ||
    !!control.status?.jobs.some(
      (job) =>
        job.dataset !== "enrichment" &&
        ["queued", "running"].includes(job.status),
    );
  return (
    <main className="settings-page data-management">
      <PageHeader
        title="Flyers & analysis"
        description="Update nearby flyers, optionally analyze eligible offers, then review the results or keep shopping."
        icon="database"
      />
      <nav className="section-navigation" aria-label="Flyer workflow">
        <a href="#update">
          <Icon name="refresh" />
          Update &amp; analyze
        </a>
        <a href="#stored-data">
          <Icon name="database" />
          Stored data
        </a>
        <a href="#sources">
          <Icon name="settings" />
          Sources &amp; tools
        </a>
      </nav>
      <section
        id="update"
        className="settings-section"
        aria-labelledby="update-title"
      >
        <h2 id="update-title">Update flyers</h2>
        <FlyerRefresh control={control} browseFrom={browseTo} />
        <Link className="btn" href={browseTo}>
          Browse offers
        </Link>
      </section>
      <WeeklyAnalysis datasetRunning={datasetRunning} />
      <DataPanel control={control} />
    </main>
  );
}
