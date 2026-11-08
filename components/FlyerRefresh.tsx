"use client";

import { useEffect, useRef } from "react";
import type { DatasetRefreshControl } from "./useDatasetRefresh";

export default function FlyerRefresh({
  control,
}: {
  control: DatasetRefreshControl;
}) {
  const {
    status,
    error,
    setError,
    busy,
    busyDataset,
    running,
    token,
    setToken,
    update,
    refresh,
  } = control;
  const job = status?.jobs.find((j) => j.dataset === "flyers");
  const activity = useRef<HTMLOListElement>(null);
  const lastEvent = job?.events?.at(-1)?.at;
  useEffect(() => {
    if (activity.current)
      activity.current.scrollTop = activity.current.scrollHeight;
  }, [lastEvent]);
  const updating =
    busyDataset === "flyers" ||
    (!!job && ["queued", "running"].includes(job.status));
  const unavailable =
    !status || !status.refresh.enabled || !status.refresh.flyers;
  const reason =
    status &&
    (!status.refresh.enabled
      ? status.refresh.reason
      : !status.refresh.flyers
        ? "Flyer updates need FLYER_REFRESH_ENABLED=1 and server-configured FLYER_LOCATIONS."
        : "");
  return (
    <div className="flyer-refresh">
      <button
        type="button"
        className="btn"
        disabled={unavailable || busy || running}
        aria-describedby={reason ? "flyer-refresh-availability" : undefined}
        onClick={() => void refresh("flyers")}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" />
        </svg>
        {updating ? "Refreshing flyers…" : "Refresh flyers"}
      </button>
      {status?.refresh.mode === "token" && !unavailable ? (
        <label className="flyer-refresh-token">
          Refresh token
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      ) : null}
      {reason ? (
        <details className="quiet-details" id="flyer-refresh-availability">
          <summary>Flyer updates unavailable · setup details</summary>
          <p>{reason}</p>
        </details>
      ) : null}
      {job ? (
        <p role={job.status === "failed" ? "alert" : "status"}>
          {job.status === "failed" ? "Flyer update failed. " : ""}
          {job.message}
        </p>
      ) : running ? (
        <p role="status">Another data update is running. Please wait.</p>
      ) : null}
      {job?.progress ? (
        <p className="flyer-fetch-counts" aria-live="polite">
          {job.progress.flyers_fetched.toLocaleString()} flyers fetched ·{" "}
          {job.progress.items_written.toLocaleString()} items saved
          {job.progress.errors
            ? ` · ${job.progress.errors.toLocaleString()} errors`
            : ""}
        </p>
      ) : null}
      {job?.events?.length ? (
        <details className="flyer-fetch-activity quiet-details" open={updating}>
          <summary>
            {updating ? "Live fetching status" : "View fetching activity"}
          </summary>
          <ol
            ref={activity}
            role="log"
            aria-label="Flyer ingestion activity"
            aria-live="off"
          >
            {job.events.map((event) => (
              <li key={`${event.at}-${event.stage}`}>
                <span>{event.message}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => {
              setError("");
              void update();
            }}
          >
            Check again
          </button>
        </p>
      ) : null}
    </div>
  );
}
