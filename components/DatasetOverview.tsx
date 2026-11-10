import type { DatasetStatus } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { referenceMonth } from "@/lib/reference-geography";

function storageSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
const updateLabel = (status: string) =>
  ({
    ok: "Completed",
    partial: "Partly completed",
    failed: "Failed",
    running: "In progress",
  })[status] ?? "Unknown status";

export default function DatasetOverview({ status }: { status: DatasetStatus }) {
  const storage = status.overview?.storage ?? [];
  const measured = storage.filter((entry) => entry.bytes !== null);
  const total = measured.reduce((sum, entry) => sum + entry.bytes!, 0);
  const updates = [...(status.overview?.flyerUpdates ?? [])].reverse();
  const max = Math.max(1, ...updates.map((run) => run.items_written));
  const matcher = status.datasets.matcher;
  const comparable = matcher?.comparable ?? 0;
  const retained = matcher?.rows_read ?? 0;
  const coverage = retained
    ? Math.min(100, Math.round((comparable / retained) * 100))
    : 0;
  return (
    <div className="dataset-overview">
      <div className="data-stats">
        <div className="data-stat">
          <span>Saved flyer items</span>
          <strong>
            {status.flyers ? status.flyers.rows.toLocaleString() : "Not loaded"}
          </strong>
          <small>
            {status.flyers?.finished_at
              ? `Updated ${formatDateTime(status.flyers.finished_at)}`
              : "No completed update recorded"}
          </small>
        </div>
        <div className="data-stat">
          <span>Monthly price records</span>
          <strong>
            {status.datasets.statscan
              ? status.datasets.statscan.rows_read.toLocaleString()
              : "Not loaded"}
          </strong>
          <small>
            {status.datasets.statscan
              ? `Through ${referenceMonth(status.datasets.statscan.latest_month)}`
              : "Statistics Canada averages"}
          </small>
        </div>
        <div className="data-stat">
          <span>Database storage</span>
          <strong>
            {measured.length ? storageSize(total) : "Not available"}
          </strong>
          <small>
            {measured.length === storage.length && storage.length
              ? "Across the databases below"
              : "Available databases only"}
          </small>
        </div>
      </div>
      <div className="data-charts">
        <section aria-labelledby="storage-title" className="data-chart">
          <h3 id="storage-title">What takes up space</h3>
          {measured.length ? (
            <>
              <div className="storage-bar" aria-hidden="true">
                {storage.map((entry, i) =>
                  entry.bytes ? (
                    <span
                      key={entry.id}
                      className={`data-color-${i}`}
                      style={{ width: `${(entry.bytes / total) * 100}%` }}
                    />
                  ) : null,
                )}
              </div>
              <ul className="storage-legend">
                {storage.map((entry, i) => (
                  <li key={entry.id}>
                    <span>
                      <i className={`data-color-${i}`} aria-hidden="true" />
                      {entry.label}
                    </span>
                    <strong>
                      {entry.bytes === null
                        ? "Not loaded"
                        : storageSize(entry.bytes)}
                    </strong>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">
              Storage details will appear when data is available.
            </p>
          )}
          <p className="fineprint">
            Database files and their write journals. Images are loaded from the
            flyer source. Downloads and logs are not included.
          </p>
        </section>
        <section aria-labelledby="coverage-title" className="data-chart">
          <h3 id="coverage-title">Price comparisons</h3>
          {matcher ? (
            <>
              <p className="data-coverage">
                <strong>{coverage}%</strong> of items in the latest comparison
                build have a comparable monthly average.
              </p>
              <meter
                min="0"
                max="100"
                value={coverage}
                aria-label="Items with comparable monthly averages"
              />
              <p className="fineprint">
                {comparable.toLocaleString()} of {retained.toLocaleString()}{" "}
                items.{" "}
                {matcher.ready
                  ? "Comparisons are current."
                  : "Source data changed. Rebuild comparisons to update them."}
              </p>
            </>
          ) : (
            <p className="muted">Comparisons have not been built yet.</p>
          )}
          <p className="fineprint">
            A comparison needs a suitable product match and a clear quantity.
            Some items have no published average.
          </p>
        </section>
      </div>
      <section
        className="data-chart data-update-chart"
        aria-labelledby="updates-title"
      >
        <h3 id="updates-title">Recent flyer updates</h3>
        <p className="muted">
          Offers processed in the last {updates.length || "few"} recorded
          updates.
        </p>
        {updates.length ? (
          <ol className="update-bars">
            {updates.map((run) => (
              <li key={run.id}>
                <div className="update-bar-label">
                  <span>{formatDateTime(run.started_at)}</span>
                  <span className={`update-state update-state--${run.status}`}>
                    {updateLabel(run.status)}
                  </span>
                </div>
                <div className="update-bar-row">
                  <div className="update-bar-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${(Math.max(0, run.items_written) / max) * 100}%`,
                      }}
                    />
                  </div>
                  <strong>{run.items_written.toLocaleString()}</strong>
                </div>
                {run.error_count > 0 && (
                  <small className="muted">
                    {run.error_count}{" "}
                    {run.error_count === 1 ? "error" : "errors"} recorded
                  </small>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="fineprint">No flyer updates have been recorded yet.</p>
        )}
        <p className="fineprint">
          An update can process the same offer again. These counts show update
          activity, not new items or a price history.
        </p>
      </section>
    </div>
  );
}
