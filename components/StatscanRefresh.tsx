"use client";

import { useState } from "react";
import Button from "./ui/Button";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import { referenceMonth } from "@/lib/reference-geography";

/** Shares protected refresh/polling with flyer fetching; no downloads on reads. */
export default function StatscanRefresh({
  control,
  blockedByAnalysis = false,
}: {
  control: DatasetRefreshControl;
  blockedByAnalysis?: boolean;
}) {
  const [showToken, setShowToken] = useState(false);
  const { status, busy, running, token, setToken, refresh } = control;
  const source = status?.datasets.statscan;
  const job = status?.jobs.find((entry) => entry.dataset === "statscan");
  const flyerJob = status?.jobs.find((entry) => entry.dataset === "flyers");
  const active = job && ["queued", "running"].includes(job.status);
  const automatic =
    flyerJob?.status === "running" && flyerJob.stage.startsWith("statscan_");
  const unavailable = !status?.refresh.enabled;
  const needsToken = status?.refresh.mode === "token";
  const failedAutomatic =
    !source && flyerJob?.flyer_result?.statscan_status === "failed";
  const label = source
    ? "Update Statistics Canada data"
    : "Load Statistics Canada data";

  async function load() {
    if (busy || running || blockedByAnalysis || unavailable) return;
    if (needsToken && !token.trim()) {
      setShowToken(true);
      return;
    }
    const started = await refresh("statscan");
    if (started) setShowToken(false);
    else if (needsToken) setShowToken(true);
  }

  return (
    <section className="settings-section" aria-labelledby="statscan-load-title">
      <h2 id="statscan-load-title">Statistics Canada averages</h2>
      <p>
        {source
          ? `Monthly averages are available through ${referenceMonth(source.latest_month)}. Suitable offers can be compared with these prices.`
          : failedAutomatic
            ? "The automatic load did not finish. Your saved flyer offers are still available. Try loading the averages again."
            : "Monthly averages load automatically after your first successful flyer fetch. You can also load them here before fetching flyers."}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        {showToken && needsToken && (
          <label>
            Statistics Canada refresh token
            <input
              type="password"
              autoComplete="off"
              autoFocus
              required
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
        )}
        <Button
          type="submit"
          disabled={unavailable || busy || running || blockedByAnalysis}
        >
          {active || automatic || control.busyDataset === "statscan"
            ? "Loading Statistics Canada data…"
            : label}
        </Button>
      </form>
      {unavailable && status && (
        <p className="fineprint">{status.refresh.reason}</p>
      )}
      {blockedByAnalysis && (
        <p role="status">
          Wait for offer analysis to finish before loading monthly averages.
        </p>
      )}
      {job && (
        <p role={job.status === "failed" ? "alert" : "status"}>{job.message}</p>
      )}
      {automatic && (
        <p role="status">
          Loading monthly averages for your saved flyers. You can keep browsing.
        </p>
      )}
      <p className="fineprint">
        Statistics Canada averages include sales and promotions. Missing or
        unsuitable comparisons remain unavailable.
      </p>
    </section>
  );
}
