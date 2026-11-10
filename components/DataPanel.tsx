"use client";
import { useState } from "react";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
export { DATA_CHANGED } from "./useDatasetRefresh";
import DatasetOverview from "./DatasetOverview";
import { DATASET_REGISTRY } from "@/lib/datasets/registry";
export default function DataPanel({
  control,
}: {
  control: DatasetRefreshControl;
}) {
  const {
    status,
    error,
    setError,
    busy,
    running,
    token,
    setToken,
    update,
    refresh,
  } = control;
  const [force, setForce] = useState(false);
  return (
    <section className="data-panel" aria-labelledby="data-title">
      <h2 id="data-title">Your data</h2>
      <p className="muted">See what is saved and when it was updated.</p>
      <div>
        {status ? (
          <>
            <DatasetOverview status={status} />
            <details className="quiet-details">
              <summary>Source details</summary>
              <p>
                Last update check: {status.lastCheck?.checked_at ?? "not yet"}.
                Suggested cadence: weekly StatCan check; weekly flyer ingest.
              </p>
              <p>
                Matching:{" "}
                {status.datasets.matcher
                  ? `${status.datasets.matcher.matched.toLocaleString()} of ${status.datasets.matcher.rows_read.toLocaleString()} retained items matched; ${status.datasets.matcher.comparable.toLocaleString()} comparable · ${status.datasets.matcher.ready ? "current" : "needs rebuilding"} · ${status.datasets.matcher.finished_at}`
                  : "not built"}
              </p>
              <ul>
                {status.registry?.map((entry) => (
                  <li key={entry.id}>
                    {entry.label}: {entry.status} · {entry.cadence}
                    {entry.nextSuggested
                      ? ` · next suggested check ${entry.nextSuggested}`
                      : ""}
                  </li>
                ))}
              </ul>
            </details>
            <details className="quiet-details">
              <summary>Update reference data</summary>
              {!status.refresh.enabled ? (
                <p className="notice">{status.refresh.reason}</p>
              ) : null}
              {status.refresh.enabled && !status.refresh.flyers ? (
                <p className="notice">
                  Flyer refresh needs FLYER_REFRESH_ENABLED=1 and
                  server-configured FLYER_LOCATIONS.
                </p>
              ) : null}
              {status.refresh.mode === "token" ? (
                <label>
                  Refresh token{" "}
                  <input
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                </label>
              ) : null}
              <label className="data-force">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(e) => setForce(e.target.checked)}
                />{" "}
                Re-download even if unchanged
              </label>
              <div className="actions">
                {DATASET_REGISTRY.filter((entry) => entry.id !== "flyers").map(
                  ({ id, action: label }) => (
                    <button
                      type="button"
                      className="btn"
                      key={id}
                      onClick={() => void refresh(id, force)}
                      disabled={busy || running || !status.refresh.enabled}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
              <ul aria-live="polite">
                {status.jobs.map((j) => (
                  <li key={j.id}>
                    {j.dataset}: {j.stage} · {j.message}
                  </li>
                ))}
              </ul>
            </details>
            {running ? (
              <p role="status">
                A dataset job is running. Refresh controls are disabled until it
                finishes.
              </p>
            ) : null}
          </>
        ) : (
          <p>Checking datasets…</p>
        )}
        {error ? (
          <p role="alert">
            {error}{" "}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setError("");
                void update();
              }}
            >
              Retry
            </button>
          </p>
        ) : null}
        <p className="fineprint">
          StatCan averages include sales and promotions; a price below average
          is not a guarantee of exceptional savings.
        </p>
        <p className="fineprint">
          Adapted from{" "}
          <a href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501">
            Statistics Canada, Monthly average retail prices for selected
            products
          </a>
          ,{" "}
          {status?.datasets.statscan?.latest_month ??
            "reference month shown with each comparison"}
          . This does not constitute an endorsement by Statistics Canada of this
          product.{" "}
          <a href="https://www.statcan.gc.ca/en/terms-conditions/open-licence">
            Statistics Canada Open Licence
          </a>
          .
        </p>
      </div>
    </section>
  );
}
