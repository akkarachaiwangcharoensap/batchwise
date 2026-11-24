"use client";
import Icon from "@/components/ui/Icon";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";

export default function FlyerRefresh({
  control,
  browseFrom,
}: {
  control: DatasetRefreshControl;
  browseFrom?: string;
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
  const normalizedPostal = (
    new URLSearchParams(browseFrom?.split("?")[1] ?? "").get("postal") ?? ""
  )
    .replace(/\s/g, "")
    .toUpperCase();
  const settingsParams = new URLSearchParams({
    from: browseFrom ?? "/",
    returnTo: "/data#update",
  });
  const [showToken, setShowToken] = useState(false);
  const tokenInput = useRef<HTMLInputElement>(null);
  const job = status?.jobs.find((j) => j.dataset === "flyers");
  const lastSuccess =
    (status?.overview?.history?.flyers ?? status?.overview?.flyerUpdates)?.find(
      (run) => run.status === "ok" && run.finished_at,
    )?.finished_at ??
    (status?.flyers?.status === "ok" ? status.flyers.finished_at : null);
  const activity = useRef<HTMLOListElement>(null);
  const lastEvent = job?.events?.at(-1)?.at;
  useEffect(() => {
    if (activity.current)
      activity.current.scrollTop = activity.current.scrollHeight;
  }, [lastEvent]);
  useEffect(() => {
    if (showToken) tokenInput.current?.focus();
  }, [showToken]);
  const updating =
    busyDataset === "flyers" ||
    (!!job && ["queued", "running"].includes(job.status));
  const unavailable =
    !status ||
    !status.refresh.enabled ||
    !(normalizedPostal
      ? (status.refresh.flyersPostal ?? status.refresh.flyers)
      : status.refresh.flyers);
  const waiting = (busy || running) && !updating;
  const needsToken = status?.refresh.mode === "token";
  const availability = !status
    ? "Checking refresh availability…"
    : unavailable
      ? status.refresh.reason ||
        (status.refresh.flyersPostal
          ? "Set a Canadian postal code in Settings to refresh flyers."
          : "Flyer downloads are disabled on this server. Enable FLYER_REFRESH_ENABLED=1 to allow updates.")
      : waiting
        ? "Another data update is running. You can keep browsing."
        : "";

  async function start() {
    if (unavailable || busy || running) return;
    if (needsToken && !token.trim()) {
      setShowToken(true);
      tokenInput.current?.focus();
      return;
    }
    if (await refresh("flyers", false, normalizedPostal || undefined)) {
      setShowToken(false);
    }
  }

  return (
    <div className="flyer-refresh">
      <form
        className="location-form"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <div className="flyer-area">
          <p>
            <strong>Flyer area:</strong>{" "}
            {normalizedPostal ||
              (status?.refresh.flyers
                ? "Server-configured locations"
                : "Choose a location")}
          </p>
          <Link className="link-btn" href={`/settings?${settingsParams}`}>
            {normalizedPostal ? "Change location" : "Set location"}
          </Link>
        </div>
        <p>
          Download nearby flyers. Other stored locations and your watchlist stay
          saved.
        </p>
        <p className="fineprint">
          Last successful update:{" "}
          {lastSuccess ? formatDateTime(lastSuccess) : "Not available"}
        </p>
        <Button
          type="submit"
          disabled={unavailable || busy || running}
          aria-describedby={
            availability && !error ? "flyer-refresh-availability" : undefined
          }
        >
          <Icon name="refresh" />
          {updating ? "Refreshing flyers…" : "Refresh flyers"}
        </Button>
      </form>
      {showToken && needsToken && !unavailable ? (
        <form
          className="flyer-refresh-feedback"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label className="flyer-refresh-token">
            Refresh token
            <input
              ref={tokenInput}
              type="password"
              autoComplete="off"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-describedby="refresh-token-help"
            />
          </label>
          <p id="refresh-token-help">
            Enter the server’s refresh token. It isn’t saved in your browser.
          </p>
          <div className="actions">
            <Button type="submit" disabled={busy || running}>
              Start refresh
            </Button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setShowToken(false);
                setToken("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {availability && !error ? (
        <p id="flyer-refresh-availability" role="status">
          {availability}
        </p>
      ) : null}
      {job &&
      !waiting &&
      !(
        busyDataset === "flyers" && !["queued", "running"].includes(job.status)
      ) ? (
        <div
          className="flyer-refresh-feedback"
          data-failed={job.status === "failed" || !!job.progress?.errors}
        >
          <span
            className="update-badge"
            data-state={
              job.status === "done" && job.progress?.errors
                ? "warning"
                : job.status
            }
            role="status"
          >
            {job.status === "done"
              ? job.progress?.errors
                ? "Updated with errors"
                : "Update applied"
              : job.status === "failed"
                ? "Update failed"
                : job.status === "queued"
                  ? "Update queued"
                  : "Updating flyers"}
          </span>
          <p role={job.status === "failed" ? "alert" : undefined}>
            {job.status === "failed" ? "Flyer refresh failed. " : ""}
            {job.message}
          </p>
          {job.progress ? (
            <p className="flyer-fetch-counts" aria-live="polite">
              {job.progress.flyers_fetched.toLocaleString()}{" "}
              {job.progress.flyers_fetched === 1 ? "flyer" : "flyers"} fetched ·{" "}
              {job.progress.items_written.toLocaleString()} items saved
              {job.progress.errors
                ? ` · ${job.progress.errors.toLocaleString()} errors`
                : ""}
            </p>
          ) : null}
          {job.events?.length ? (
            <details
              key={job.id}
              className="flyer-fetch-activity quiet-details"
            >
              <summary className="disclosure-trigger">
                <DisclosureTitle>View refresh activity</DisclosureTitle>
              </summary>
              <ol
                ref={activity}
                role="log"
                aria-label="Flyer ingestion activity"
                aria-live="off"
                tabIndex={0}
              >
                {job.events.map((event, index) => (
                  <li key={`${event.at}-${index}`}>
                    <span>{event.message}</span>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </div>
      ) : updating ? (
        <p role="status">Starting refresh… You can keep browsing.</p>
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
