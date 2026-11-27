import type { Job } from "@/lib/types";
import InfoTip from "./InfoTip";

/** Counts are reported by ingest, not estimates or unique-product totals. */
export default function FlyerUpdateProgress({
  job,
  averagesRecovered = false,
}: {
  job: Job;
  averagesRecovered?: boolean;
}) {
  const progress = job.progress;
  const active = job.status === "queued" || job.status === "running";
  const phase =
    job.status === "queued"
      ? "Waiting to start"
      : job.status === "done"
        ? "Update finished"
        : job.status === "cancelled"
          ? "Update cancelled"
          : job.status === "failed"
            ? job.flyer_result
              ? "Flyers saved; review the comparison update"
              : "Update stopped; review the activity"
            : ((
                {
                  checking: "Checking update availability",
                  downloading: "Finding and downloading flyers",
                  listing: "Finding nearby flyers",
                  fetching: "Downloading a flyer",
                  saved: "Saving flyer offers",
                  fetch_error: "Continuing after a download error",
                  complete: "Flyer downloads finished",
                  matching: "Updating price comparisons",
                  statscan_checking: "Checking Statistics Canada data",
                  statscan_downloading:
                    "Downloading Statistics Canada averages",
                  statscan_validating: "Validating monthly averages",
                  statscan_loading: "Saving monthly averages",
                } as Record<string, string>
              )[job.stage] ?? "Updating flyers");
  const store =
    active && ["fetching", "saved", "fetch_error"].includes(job.stage)
      ? progress?.current_store
      : null;
  return (
    <div className="flyer-update-progress">
      <p className="flyer-update-phase">
        <strong>{active ? "Current step:" : "Latest update:"}</strong> {phase}
      </p>
      {store && (
        <p>
          <strong>
            {job.stage === "saved" ? "Last processed store:" : "Current store:"}
          </strong>{" "}
          {store}
        </p>
      )}
      {progress ? (
        <>
          <dl
            className="flyer-update-counts"
            aria-label="Flyer update breakdown"
            aria-live="polite"
            aria-atomic="true"
          >
            {(
              [
                ["Flyers fetched", progress.flyers_fetched],
                ["Offers saved", progress.items_written],
                ["Listings removed", progress.items_removed],
                ["Download errors", progress.errors],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {Number.isFinite(value) && value >= 0
                    ? value.toLocaleString()
                    : "Unavailable"}
                </dd>
              </div>
            ))}
          </dl>
          <p className="fineprint flyer-update-count-help">
            Reported totals for this download run.
            <InfoTip label="About flyer update counts">
              Saved offers count inserts and updates, including repeats. Removed
              listings are not a measure of storage freed. Download errors
              exclude comparison and AI failures. There is no total-flyer count
              to calculate a completion percentage.
            </InfoTip>
          </p>
        </>
      ) : (
        <p className="fineprint">
          {active
            ? "Waiting for download counts. A total and completion percentage are not available."
            : "Download counts were not recorded for this update."}
        </p>
      )}
      {job.flyer_result && (
        <dl className="flyer-update-outcomes" aria-label="Update outcomes">
          <div>
            <dt>Flyer data</dt>
            <dd>
              {job.flyer_result.source_status === "ok"
                ? "Saved"
                : "Saved with download errors"}
            </dd>
          </div>
          {job.flyer_result.statscan_status && (
            <div>
              <dt>Statistics Canada data</dt>
              <dd>
                {averagesRecovered
                  ? "Loaded after this flyer fetch"
                  : job.flyer_result.statscan_status === "failed"
                    ? "Unavailable; saved flyers are retained"
                    : job.flyer_result.statscan_status === "loaded"
                      ? "Loaded automatically"
                      : "Already available"}
              </dd>
            </div>
          )}
          <div>
            <dt>Price comparisons</dt>
            <dd>
              {job.flyer_result.comparison_status === "failed"
                ? "Failed; saved flyers are retained"
                : job.flyer_result.comparison_status === "checked"
                  ? "Checked against available reference data"
                  : averagesRecovered
                    ? "Not run during this flyer fetch"
                    : "Not run; reference data was unavailable"}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
