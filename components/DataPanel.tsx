"use client";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useState } from "react";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
export { DATA_CHANGED } from "./useDatasetRefresh";
import DataFiles from "./DataFiles";
import SourceDetails from "./SourceDetails";
import DatasetOverview from "./DatasetOverview";
import { DATASET_REGISTRY } from "@/lib/datasets/registry";
export default function DataPanel({
  control,
  view,
}: {
  control: DatasetRefreshControl;
  view: "storage" | "sources";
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
    <section
      id={view === "storage" ? "stored-data" : "sources"}
      className="data-panel"
      aria-labelledby={`data-title-${view}`}
    >
      <h2 id={`data-title-${view}`}>
        {view === "storage" ? "Stored data" : "Sources & tools"}
      </h2>
      <p className="muted">
        {view === "storage" ? (
          <>
            Review retained flyer offers, monthly averages and calculated
            comparisons. Deleting a group requires a preview and confirmation;
            personal watchlists stay saved.
          </>
        ) : (
          "Inspect data sources, update monthly averages or rebuild calculated comparisons."
        )}
      </p>
      <div>
        {status ? (
          <>
            {view === "storage" && (
              <>
                <DatasetOverview status={status} control={control} />

                <section
                  className="data-file-section"
                  aria-labelledby="stored-files-title"
                >
                  <h2 id="stored-files-title">Stored files</h2>
                  <DataFiles
                    kind="backups"
                    entries={status.overview?.files?.backups ?? []}
                    control={control}
                  />
                  <DataFiles
                    kind="downloads"
                    entries={status.overview?.files?.downloads ?? []}
                    control={control}
                  />
                </section>
              </>
            )}
            {view === "sources" && (
              <>
                <section
                  className="data-tools-section"
                  aria-label="Reference data tools"
                >
                  <SourceDetails status={status} />
                  <details className="quiet-details">
                    <summary className="disclosure-trigger">
                      <DisclosureTitle>Update reference data</DisclosureTitle>
                    </summary>
                    {!status.refresh.enabled ? (
                      <p className="notice">{status.refresh.reason}</p>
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
                      {DATASET_REGISTRY.filter(
                        (entry) => entry.id !== "flyers",
                      ).map(({ id }) => (
                        <Button
                          type="button"
                          key={id}
                          onClick={() => void refresh(id, force)}
                          disabled={busy || running || !status.refresh.enabled}
                        >
                          {id === "statscan"
                            ? "Update monthly averages"
                            : "Rebuild comparisons"}
                        </Button>
                      ))}
                    </div>
                    <ul aria-live="polite">
                      {status.jobs.map((j) => (
                        <li key={j.id}>
                          {j.dataset}: {j.stage} · {j.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                </section>
              </>
            )}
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
