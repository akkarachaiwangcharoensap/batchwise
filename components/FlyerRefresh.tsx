"use client";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loadPrefs, savePrefs } from "@/lib/prefs";
import type { DatasetRefreshControl } from "./useDatasetRefresh";

export default function FlyerRefresh({
  control,
  browseFrom,
  pagePath = "/settings",
}: {
  control: DatasetRefreshControl;
  browseFrom?: string;
  pagePath?: "/settings" | "/data";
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
  const router = useRouter();
  const [postal, setPostal] = useState("");
  const [savedPostal, setSavedPostal] = useState("");
  const [locationMessage, setLocationMessage] = useState("");
  const browseQuery = browseFrom ? (browseFrom.split("?")[1] ?? "") : null;
  useEffect(() => {
    const params = new URLSearchParams(browseQuery ?? loadPrefs() ?? "");
    const value = params.get("postal") ?? "";
    setPostal(value);
    setSavedPostal(value);
  }, [browseQuery]);
  const normalizedPostal = postal.replace(/\s/g, "").toUpperCase();
  const [showToken, setShowToken] = useState(false);
  const tokenInput = useRef<HTMLInputElement>(null);
  const job = status?.jobs.find((j) => j.dataset === "flyers");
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
          ? "Enter a Canadian postal code to refresh flyers."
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
    if (
      normalizedPostal &&
      !/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(
        normalizedPostal,
      )
    ) {
      setError("Enter a valid Canadian postal code, such as K1A 0B1.");
      return;
    }
    if (await refresh("flyers", false, normalizedPostal || undefined)) {
      setShowToken(false);
      if (normalizedPostal) {
        const params = new URLSearchParams(browseQuery ?? loadPrefs() ?? "");
        params.set("postal", normalizedPostal);
        params.delete("offset");
        savePrefs(params.toString());
        setSavedPostal(normalizedPostal);
        router.replace(
          `${pagePath}?from=${encodeURIComponent(`/?${params}`)}`,
          {
            scroll: false,
          },
        );
        try {
          sessionStorage.setItem("flyer:navigation-browse", `/?${params}`);
        } catch {
          /* ordinary links still work */
        }
        setLocationMessage(
          `Location saved: ${normalizedPostal}. Your watchlist stays saved.`,
        );
      }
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
        <label>
          Flyer postal code
          <input
            aria-label="Flyer postal code"
            autoComplete="postal-code"
            placeholder="e.g. K1A 0B1"
            aria-describedby="flyer-postal-help"
            maxLength={7}
            value={postal}
            disabled={busy || running}
            onChange={(e) => setPostal(e.target.value)}
          />
        </label>
        <p id="flyer-postal-help">
          Enter a Canadian postal code, then refresh to save your location and
          download nearby flyers.
        </p>
        <button
          type="submit"
          className="btn"
          disabled={unavailable || busy || running}
          aria-describedby={
            availability && !error ? "flyer-refresh-availability" : undefined
          }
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
          {updating
            ? "Refreshing flyers…"
            : normalizedPostal !== savedPostal
              ? "Save location & refresh"
              : "Refresh flyers"}
        </button>
      </form>
      {locationMessage && (
        <p className="location-confirmation" role="status">
          {locationMessage}
        </p>
      )}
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
            <button type="submit" className="btn" disabled={busy || running}>
              Start refresh
            </button>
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
