"use client";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useEffect, useState } from "react";
import DataPagination, { useDataPage } from "./DataPagination";
import DataRemoval from "./DataRemoval";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import type { DatasetStatus } from "@/lib/types";
import { storageSize, formatDateTime } from "@/lib/format";
import { referenceMonth } from "@/lib/reference-geography";

const updateLabel = (status: string) =>
  ({
    ok: "Completed",
    partial: "Partly completed",
    failed: "Failed",
    running: "In progress",
  })[status] ?? "Unknown status";

export default function DatasetOverview({
  status,
  control,
}: {
  status: DatasetStatus;
  control: DatasetRefreshControl;
}) {
  const [message, setMessage] = useState("");
  const [selectedMonthly, setSelectedMonthly] = useState<number[]>([]);
  const [selectedFlyers, setSelectedFlyers] = useState<number[]>([]);
  const [selectedComparisons, setSelectedComparisons] = useState<number[]>([]);
  useEffect(() => {
    setSelectedMonthly([]);
    setSelectedFlyers([]);
    setSelectedComparisons([]);
  }, [status.datasets.generation]);
  const reportMonthly = (text: string) => {
    setMessage(text);
    setSelectedMonthly([]);
  };
  const reportFlyers = (text: string) => {
    setMessage(text);
    setSelectedFlyers([]);
  };
  const reportComparisons = (text: string) => {
    setMessage(text);
    setSelectedComparisons([]);
  };
  const storage = status.overview?.storage ?? [];
  const measured = storage.filter((entry) => entry.bytes !== null);
  const total = measured.reduce((sum, entry) => sum + entry.bytes!, 0);
  const flyerPaging = useDataPage(
    status.overview?.history?.flyers ?? status.overview?.flyerUpdates ?? [],
  );
  const monthlyPaging = useDataPage(
    status.overview?.history?.statscan ?? status.overview?.monthlyUpdates ?? [],
  );
  const comparisonPaging = useDataPage(
    status.overview?.history?.matcher ??
      status.overview?.comparisonUpdates ??
      [],
  );
  const updates = flyerPaging.entries;
  const max = Math.max(1, ...updates.map((run) => run.items_written));
  const monthlyUpdates = monthlyPaging.entries;
  const monthlyIds = monthlyUpdates.map((run) => run.id);
  const chosenMonthly = selectedMonthly.filter((id) => monthlyIds.includes(id));
  const comparisonUpdates = comparisonPaging.entries;
  const flyerIds = updates.map((run) => run.id);
  const comparisonIds = comparisonUpdates.map((run) => run.id);
  const chosenFlyers = selectedFlyers.filter((id) => flyerIds.includes(id));
  const chosenComparisons = selectedComparisons.filter((id) =>
    comparisonIds.includes(id),
  );
  const toggle = (values: number[], id: number) =>
    values.includes(id)
      ? values.filter((value) => value !== id)
      : [...values, id];
  const savedFlyers = status.overview?.flyerItems ?? status.flyers?.rows;
  const matcher = status.datasets.matcher;
  const comparable = matcher?.comparable ?? 0;
  const retained = matcher?.rows_read ?? 0;
  const coverage = retained
    ? Math.min(100, Math.round((comparable / retained) * 100))
    : 0;
  return (
    <div className="dataset-overview">
      {message && (
        <p role="status" className="data-removal-feedback">
          {message}
        </p>
      )}
      {status.overview?.storageCleanupPending && (
        <p role="status" className="notice">
          Data is deleted. Storage cleanup is retrying automatically; the
          storage total will update when it finishes.
        </p>
      )}
      <div className="data-stats">
        <div className="data-stat">
          <span>Saved flyer items</span>
          <strong>
            {savedFlyers == null ? "Not loaded" : savedFlyers.toLocaleString()}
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
            {status.overview?.monthlyRecords != null
              ? status.overview.monthlyRecords.toLocaleString()
              : status.datasets.statscan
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
      <section
        className="data-chart data-update-chart"
        aria-labelledby="updates-title"
      >
        <h3 id="updates-title">Flyer fetch groups</h3>
        <p className="muted">
          Each group contains offers saved by one fetch and their calculated
          comparisons. Newer versions saved by another group stay.
        </p>
        <div className="data-update-history">
          {!!updates.length && (
            <div className="data-selection-bar">
              <label>
                <input
                  type="checkbox"
                  aria-label="Select all shown flyer updates"
                  disabled={control.busy || control.running}
                  checked={chosenFlyers.length === flyerIds.length}
                  onChange={(e) =>
                    setSelectedFlyers(e.target.checked ? flyerIds : [])
                  }
                />
                Select all shown
              </label>
              {chosenFlyers.length > 0 && (
                <span>{chosenFlyers.length} selected</span>
              )}
              <DataRemoval
                key={`flyers:${chosenFlyers.join(",")}`}
                targets={chosenFlyers.map((id) => ({ dataset: "flyers", id }))}
                triggerLabel="Delete selected"
                label={`${chosenFlyers.length} selected flyer update${chosenFlyers.length === 1 ? "" : "s"}`}
                control={control}
                onRemoved={(text) => {
                  setMessage(text);
                  setSelectedFlyers([]);
                }}
              />
            </div>
          )}
          {updates.length ? (
            <ol className="update-bars">
              {updates.map((run) => (
                <li key={run.id}>
                  <div className="update-bar-label">
                    <span>
                      <label className="data-entry-select">
                        <input
                          type="checkbox"
                          aria-label={`Select flyer update #${run.id}`}
                          disabled={control.busy || control.running}
                          checked={chosenFlyers.includes(run.id)}
                          onChange={() =>
                            setSelectedFlyers((ids) => toggle(ids, run.id))
                          }
                        />
                        Group #{run.id} · {formatDateTime(run.started_at)}
                      </label>
                    </span>
                    <span
                      className={`update-state update-state--${run.status}`}
                    >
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
                  <div className="update-owned-data">
                    <p className="fineprint">
                      {run.remaining_items == null
                        ? "Remaining offers are counted before deletion."
                        : `${run.remaining_items.toLocaleString()} retained offers`}
                      {" · "}
                      {(run.dependent_comparisons ?? 0).toLocaleString()}{" "}
                      dependent comparisons
                    </p>
                    <DataRemoval
                      target={{ dataset: "flyers", id: run.id }}
                      label={`flyer update #${run.id}`}
                      triggerLabel="Delete group"
                      control={control}
                      onRemoved={reportFlyers}
                    />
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
            <p className="fineprint">
              No flyer updates have been recorded yet.
            </p>
          )}
        </div>
        <DataPagination
          label="Flyer groups"
          paging={flyerPaging}
          disabled={control.busy || control.running}
          onChange={(page) => {
            setSelectedFlyers([]);
            flyerPaging.setPage(page);
          }}
        />
        <DataRemoval
          clearDataset="flyers"
          triggerLabel="Clear all flyer data"
          label="all flyer data"
          control={control}
          onRemoved={reportFlyers}
        />
        <p className="fineprint">
          An update can process the same offer again. These counts show update
          activity, not new items or a price history. Delete removes only data
          still owned by the selected update; newer versions stay.
        </p>
      </section>
      <section
        className="data-chart data-update-chart"
        aria-labelledby="monthly-updates-title"
      >
        <h3 id="monthly-updates-title">Monthly-average import groups</h3>
        <p className="muted">
          Each group contains monthly observations across regions and their
          dependent comparisons.
        </p>
        <div className="data-update-history">
          {!!monthlyUpdates.length && (
            <div className="data-selection-bar">
              <label>
                <input
                  type="checkbox"
                  aria-label="Select all shown monthly-average imports"
                  disabled={control.busy || control.running}
                  checked={chosenMonthly.length === monthlyIds.length}
                  onChange={(e) =>
                    setSelectedMonthly(e.target.checked ? monthlyIds : [])
                  }
                />
                Select all shown
              </label>
              {chosenMonthly.length > 0 && (
                <span>{chosenMonthly.length} selected</span>
              )}
              <DataRemoval
                key={`monthly:${chosenMonthly.join(",")}`}
                targets={chosenMonthly.map((id) => ({
                  dataset: "statscan",
                  id,
                }))}
                triggerLabel="Delete selected"
                label={`${chosenMonthly.length} selected monthly-average import${chosenMonthly.length === 1 ? "" : "s"}`}
                control={control}
                onRemoved={(text) => {
                  setMessage(text);
                  setSelectedMonthly([]);
                }}
              />
            </div>
          )}
          {monthlyUpdates.length ? (
            <ul className="comparison-updates">
              {monthlyUpdates.map((run) => (
                <li key={run.id}>
                  <label className="data-entry-select">
                    <input
                      type="checkbox"
                      aria-label={`Select monthly-average import #${run.id}`}
                      disabled={control.busy || control.running}
                      checked={chosenMonthly.includes(run.id)}
                      onChange={() =>
                        setSelectedMonthly((ids) => toggle(ids, run.id))
                      }
                    />
                    Group #{run.id} · {formatDateTime(run.finished_at)}
                  </label>
                  <p>
                    {run.remaining_records.toLocaleString()} observations ·{" "}
                    {(run.dependent_comparisons ?? 0).toLocaleString()}{" "}
                    dependent comparisons
                  </p>
                  <p className="fineprint">
                    {run.first_month && run.last_month
                      ? `${referenceMonth(run.first_month)} to ${referenceMonth(run.last_month)}`
                      : "History only. Newer imports have replaced these observations."}
                  </p>
                  <DataRemoval
                    target={{ dataset: "statscan", id: run.id }}
                    label={`monthly-average import #${run.id}`}
                    triggerLabel="Delete group"
                    control={control}
                    onRemoved={reportMonthly}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="fineprint">No monthly-average imports saved.</p>
          )}
        </div>
        <DataPagination
          label="Monthly import groups"
          paging={monthlyPaging}
          disabled={control.busy || control.running}
          onChange={(page) => {
            setSelectedMonthly([]);
            monthlyPaging.setPage(page);
          }}
        />
        <DataRemoval
          clearDataset="statscan"
          disabled={
            !storage.some(
              (entry) => entry.id === "statscan" && entry.bytes != null,
            )
          }
          triggerLabel="Clear all monthly averages"
          label="all monthly-average data"
          control={control}
          onRemoved={reportMonthly}
        />
      </section>
      <details className="data-derived settings-section">
        <summary className="disclosure-trigger">
          <DisclosureTitle>Calculated comparisons · advanced</DisclosureTitle>
        </summary>
        <p className="muted">
          These are generated from flyers and monthly averages. Source deletions
          remove their dependent comparisons automatically. Clear them
          separately only if you want to rebuild calculations while keeping
          source data.
        </p>
        <section
          className="data-chart data-update-chart"
          aria-labelledby="comparison-updates-title"
        >
          <h3 id="comparison-updates-title">Saved comparison updates</h3>
          <p className="muted">
            Product links and calculations saved by each matching update.
          </p>
          {!!comparisonUpdates.length && (
            <div className="data-selection-bar">
              <label>
                <input
                  type="checkbox"
                  aria-label="Select all shown comparison updates"
                  disabled={control.busy || control.running}
                  checked={chosenComparisons.length === comparisonIds.length}
                  onChange={(e) =>
                    setSelectedComparisons(
                      e.target.checked ? comparisonIds : [],
                    )
                  }
                />
                Select all shown
              </label>
              {chosenComparisons.length > 0 && (
                <span>{chosenComparisons.length} selected</span>
              )}
              <DataRemoval
                key={`comparison:${chosenComparisons.join(",")}`}
                targets={chosenComparisons.map((id) => ({
                  dataset: "matcher",
                  id,
                }))}
                triggerLabel="Delete selected"
                label={`${chosenComparisons.length} selected comparison update${chosenComparisons.length === 1 ? "" : "s"}`}
                control={control}
                onRemoved={(text) => {
                  setMessage(text);
                  setSelectedComparisons([]);
                }}
              />
            </div>
          )}
          {comparisonUpdates.length ? (
            <ul className="comparison-updates">
              {comparisonUpdates.map((run) => (
                <li key={run.id}>
                  <div className="update-bar-label">
                    <span>
                      <label className="data-entry-select">
                        <input
                          type="checkbox"
                          aria-label={`Select comparison update #${run.id}`}
                          disabled={control.busy || control.running}
                          checked={chosenComparisons.includes(run.id)}
                          onChange={() =>
                            setSelectedComparisons((ids) => toggle(ids, run.id))
                          }
                        />
                        Group #{run.id} · {formatDateTime(run.finished_at)}
                      </label>
                    </span>
                    <span>
                      {run.current ? "Latest update" : "Earlier update"}
                    </span>
                  </div>
                  <p>
                    {run.remaining_items.toLocaleString()} product links ·{" "}
                    {run.comparison_records.toLocaleString()} regional
                    comparison records · {run.archived_items.toLocaleString()}{" "}
                    archived products
                  </p>
                  {run.remaining_items === 0 &&
                    run.comparison_records === 0 &&
                    run.archived_items === 0 && (
                      <p className="fineprint">
                        History only. No product links, comparison records or
                        archives remain.
                      </p>
                    )}
                  <DataRemoval
                    target={{ dataset: "matcher", id: run.id }}
                    label={`comparison update #${run.id}`}
                    control={control}
                    onRemoved={reportComparisons}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="fineprint">No saved comparison updates.</p>
          )}
          <DataPagination
            label="Comparison updates"
            paging={comparisonPaging}
            disabled={control.busy || control.running}
            onChange={(page) => {
              setSelectedComparisons([]);
              comparisonPaging.setPage(page);
            }}
          />
          <DataRemoval
            clearDataset="matcher"
            disabled={
              !storage.some(
                (entry) => entry.id === "benchmark" && entry.bytes != null,
              )
            }
            triggerLabel="Clear all comparisons"
            label="all comparison data"
            control={control}
            onRemoved={reportComparisons}
          />
        </section>
      </details>
      <details className="data-storage-details settings-section">
        <summary className="disclosure-trigger">
          <DisclosureTitle>
            Storage breakdown &amp; comparison coverage
          </DisclosureTitle>
        </summary>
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
                      <div className="storage-controls">
                        <strong>
                          {entry.bytes === null
                            ? "Not loaded"
                            : storageSize(entry.bytes)}
                        </strong>
                      </div>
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
              Database files and their write journals. Images are loaded from
              the flyer source. Downloads, logs and cleanup backups are not
              included. Space is reclaimed automatically after deletion. Empty
              databases retain a small amount of schema storage.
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
              <p className="muted">
                No active comparison data. Use Rebuild comparisons to create it.
              </p>
            )}
            {!!status.overview?.comparisonResults?.length && (
              <details className="quiet-details comparison-breakdown">
                <summary className="disclosure-trigger">
                  <DisclosureTitle>Results by region</DisclosureTitle>
                </summary>
                <p className="fineprint">
                  One product can have a comparison record for each region.
                  These counts include all saved regional records.
                </p>
                <dl>
                  {status.overview.comparisonResults.map((entry) => (
                    <div key={entry.status}>
                      <dt>
                        {(
                          {
                            below_benchmark: "Below average",
                            near_benchmark: "Near average",
                            above_benchmark: "Above average",
                            not_comparable: "Cannot compare",
                            no_benchmark: "No suitable average",
                          } as Record<string, string>
                        )[entry.status] ?? entry.status}
                      </dt>
                      <dd>{entry.records.toLocaleString()}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
            <p className="fineprint">
              A comparison needs a suitable product match and a clear quantity.
              Some items have no published average.
            </p>
          </section>
        </div>
      </details>
    </div>
  );
}
