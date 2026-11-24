"use client";
import Icon from "@/components/ui/Icon";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import FlyerUpdateProgress from "./FlyerUpdateProgress";

export default function FlyerRefresh({
  control,
  browseFrom,
  blockedByAnalysis = false,
}: {
  control: DatasetRefreshControl;
  browseFrom?: string;
  blockedByAnalysis?: boolean;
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
  const [followingLog, setFollowingLog] = useState(true);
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
    if (activity.current && followingLog)
      activity.current.scrollTop = activity.current.scrollHeight;
  }, [lastEvent, followingLog]);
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
  const waiting = (busy || running || blockedByAnalysis) && !updating;
  const needsToken = status?.refresh.mode === "token";
  const availability = !status
    ? "Checking refresh availability…"
    : unavailable
      ? status.refresh.reason ||
        (status.refresh.flyersPostal
          ? "Set a Canadian postal code in Settings to refresh flyers."
          : "Flyer downloads are disabled on this server. Enable FLYER_REFRESH_ENABLED=1 to allow updates.")
      : blockedByAnalysis && !updating
        ? "Analysis is starting or running. Wait for it to stop before updating flyers. You can keep browsing."
        : waiting
          ? "Another data update is running. You can keep browsing."
          : "";

  async function start() {
    if (unavailable || busy || running || blockedByAnalysis) return;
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
        className="location-form flyer-update-form"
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
          Download nearby flyers and save their offers. Available monthly
          reference data is used to update price comparisons afterward. AI
          analysis is a separate, optional step below. Your watchlist stays
          saved.
        </p>
        <p className="fineprint">
          Last successful update:{" "}
          {lastSuccess ? formatDateTime(lastSuccess) : "Not available"}
        </p>
        <Button
          variant="primary"
          type="submit"
          disabled={unavailable || busy || running || blockedByAnalysis}
          aria-describedby={
            availability && !error ? "flyer-refresh-availability" : undefined
          }
        >
          <Icon name="refresh" />
          {updating ? "Updating flyers…" : "Update flyers"}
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
            <Button
              type="submit"
              disabled={busy || running || blockedByAnalysis}
            >
              Start update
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
                ? job.flyer_result
                  ? "Flyers saved; comparisons need attention"
                  : "Update failed"
                : job.status === "queued"
                  ? "Update queued"
                  : "Updating flyers"}
          </span>
          <p role={job.status === "failed" ? "alert" : undefined}>
            {job.message}
          </p>
          <FlyerUpdateProgress job={job} />
          {job.flyer_result?.comparison_status === "failed" && (
            <Link
              className="link-btn"
              href={`/data?${new URLSearchParams({ tab: "sources", from: browseFrom ?? "/" })}#sources`}
            >
              Review comparison tools
            </Link>
          )}
          {job.events?.length ? (
            <details
              key={job.id}
              className="flyer-fetch-activity quiet-details"
              onToggle={(event) => {
                if (
                  event.currentTarget.open &&
                  followingLog &&
                  activity.current
                )
                  activity.current.scrollTop = activity.current.scrollHeight;
              }}
            >
              <summary className="disclosure-trigger">
                <DisclosureTitle>View update activity</DisclosureTitle>
              </summary>
              <ol
                ref={activity}
                role="log"
                aria-label="Flyer update activity"
                aria-live="off"
                tabIndex={0}
                onScroll={(event) => {
                  const log = event.currentTarget;
                  setFollowingLog(
                    log.scrollHeight - log.clientHeight - log.scrollTop < 40,
                  );
                }}
              >
                {job.events.map((event, index) => (
                  <li key={`${event.at}-${index}`}>
                    <time dateTime={event.at}>
                      {new Date(event.at).toLocaleTimeString("en-CA", {
                        timeZone: "America/Toronto",
                      })}
                    </time>
                    {" · "}
                    <span>{event.message}</span>
                  </li>
                ))}
              </ol>
              {!followingLog && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setFollowingLog(true)}
                >
                  Jump to latest
                </button>
              )}
              <p className="fineprint">
                Latest 30 recorded updates. Counts cover this run, not just the
                visible activity.
              </p>
            </details>
          ) : null}
        </div>
      ) : updating ? (
        <p role="status">Starting update… You can keep browsing.</p>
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
