"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { referenceMonth } from "@/lib/reference-geography";
import { DATASET_REGISTRY } from "@/lib/datasets/registry";
import type { DatasetStatus } from "@/lib/types";
export const DATA_CHANGED = "flyer:datasets-changed";
export default function DataPanel() {
  const [status, setStatus] = useState<DatasetStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [force, setForce] = useState(false);
  const [token, setToken] = useState("");
  const generation = useRef<string | null>(null);
  const update = useCallback(async () => {
    try {
      const res = await fetch("/api/datasets", { cache: "no-store" });
      if (!res.ok)
        throw new Error("Couldn’t check dataset status. Retry in a moment.");
      const next = (await res.json()) as DatasetStatus;
      if (generation.current && generation.current !== next.datasets.generation)
        window.dispatchEvent(new Event(DATA_CHANGED));
      generation.current = next.datasets.generation;
      setStatus(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const running =
    status?.jobs.some((j) => ["queued", "running"].includes(j.status)) ?? false;
  useEffect(() => {
    void update();
    const timer = setInterval(() => void update(), running ? 2000 : 30000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [update, running]);
  async function refresh(dataset: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/datasets/${dataset}/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ force }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Refresh failed to start.");
      await update();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="data-panel">
      <summary>
        Data ·{" "}
        {status?.datasets.statscan
          ? `reference data for ${referenceMonth(status.datasets.statscan.latest_month)}`
          : "benchmark status"}
      </summary>
      <div>
        <h2>Data sources</h2>
        {status ? (
          <>
            <p>
              Flyers: {status.flyers?.rows.toLocaleString() ?? "0"} items ·
              updated{" "}
              {status.flyers?.finished_at
                ? `${status.flyers.finished_at} UTC`
                : "not yet"}{" "}
              · {status.flyers?.status ?? "unavailable"}
            </p>
            <p>
              StatCan:{" "}
              {status.datasets.statscan?.rows_read.toLocaleString() ?? "0"}{" "}
              monthly observations · reference{" "}
              {status.datasets.statscan?.latest_month ?? "not loaded"} · loaded{" "}
              {status.datasets.statscan?.finished_at ?? "not yet"}
            </p>
            <details className="quiet-details">
              <summary>Update history & technical details</summary>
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
              <summary>Update data (administration)</summary>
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
                {DATASET_REGISTRY.map(({ id, action: label }) => (
                  <button
                    type="button"
                    className="btn"
                    key={id}
                    onClick={() => void refresh(id)}
                    disabled={
                      busy ||
                      running ||
                      !status.refresh.enabled ||
                      (id === "flyers" && !status.refresh.flyers)
                    }
                    title={
                      id === "flyers" && !status.refresh.flyers
                        ? "Requires server-configured locations and explicit opt-in"
                        : undefined
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </details>
            {running ? (
              <p role="status">
                A dataset job is running. Refresh controls are disabled until it
                finishes.
              </p>
            ) : null}
            <ul aria-live="polite">
              {status.jobs.map((j) => (
                <li key={j.id}>
                  {j.dataset}: {j.stage} · {j.message}
                </li>
              ))}
            </ul>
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
    </details>
  );
}
