"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loadPrefs, savePrefs } from "@/lib/prefs";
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
  const router = useRouter();
  const [postal, setPostal] = useState("");
  const [savedPostal, setSavedPostal] = useState("");
  const [locationMessage, setLocationMessage] = useState("");
  const [browseTo, setBrowseTo] = useState("/");
  useEffect(() => {
    const params = new URLSearchParams(loadPrefs() ?? "");
    const value = params.get("postal") ?? "";
    setPostal(value);
    setSavedPostal(value);
    setBrowseTo(`/?${params}`);
  }, []);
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
    !status || !status.refresh.enabled || !status.refresh.flyers;
  const waiting = (busy || running) && !updating;
  const needsToken = status?.refresh.mode === "token";
  const availability = !status
    ? "Checking refresh availability…"
    : unavailable
      ? "Flyer refresh is unavailable. See Data sources below for setup details."
      : waiting
        ? "Another data update is running. You can keep browsing."
        : "";

  async function start() {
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
        const params = new URLSearchParams(loadPrefs() ?? "");
        params.set("postal", normalizedPostal);
        params.delete("offset");
        savePrefs(params.toString());
        setSavedPostal(normalizedPostal);
        setBrowseTo(`/?${params}`);
        router.replace(`/settings?from=${encodeURIComponent(`/?${params}`)}`, {
          scroll: false,
        });
        try {
          sessionStorage.setItem("flyer:navigation-browse", `/?${params}`);
        } catch {
          /* ordinary links still work */
        }
        setLocationMessage(
          `Fetching flyers for ${normalizedPostal}. Your watchlist stays saved.`,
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
            maxLength={7}
            value={postal}
            disabled={busy || running}
            onChange={(e) => setPostal(e.target.value)}
          />
        </label>
        <p>
          Use a postal code near your home. Saving a location starts its flyer
          refresh automatically.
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
      {locationMessage && <p role="status">{locationMessage}</p>}
      <Link className="link-btn" href={browseTo}>
        Browse this location →
      </Link>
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
          <p role={job.status === "failed" ? "alert" : "status"}>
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
              <summary>View refresh activity</summary>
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
