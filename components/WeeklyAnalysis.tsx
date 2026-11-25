"use client";
import Button from "./ui/Button";
import { ANALYSIS_CATEGORIES } from "@/lib/analysis-eligibility";
import { categoryLabel } from "@/lib/categories";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/types";
import { currentFlyerWeek } from "@/lib/flyer-history";
import InfoTip from "./InfoTip";
import CategoryLabel from "./CategoryLabel";

interface AnalysisStatus {
  enabled: boolean;
  mode: string;
  reason: string;
  job: Job | null;
  run?: {
    week: string;
    status: string;
    total: number;
    completed: number;
    skipped_count: number;
  } | null;
  blocking_href?: string;
}

function duration(seconds: number) {
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)} hr`;
  return seconds < 60
    ? `${Math.round(seconds)} sec`
    : `${Math.ceil(seconds / 60)} min`;
}

export default function WeeklyAnalysis({
  datasetRunning = false,
  onActivityChange,
}: {
  datasetRunning?: boolean;
  onActivityChange?: (active: boolean) => void;
}) {
  const [status, setStatus] = useState<AnalysisStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [token, setToken] = useState("");
  const [pending, setPending] = useState<
    "start" | "resume" | "download" | "cancel" | "evidence" | null
  >(null);
  const submitting = useRef(false);
  const sequence = useRef(0);
  const activity = useRef<HTMLOListElement>(null);
  const [followingLog, setFollowingLog] = useState(true);
  const credential = useRef<HTMLInputElement>(null);
  const job = status?.job;
  const running = !!job && ["queued", "running"].includes(job.status);
  const analysis = job?.analysis;
  const week = currentFlyerWeek();
  const currentRun = status?.run?.week === week ? status.run : null;
  const currentAnalysis = analysis?.week === week ? analysis : null;
  const hasRun = !!(currentRun || currentAnalysis);
  const outcome = currentAnalysis?.outcome ?? currentRun?.status ?? job?.status;
  const progress = currentAnalysis ?? currentRun;
  const resumable =
    !running &&
    hasRun &&
    outcome !== "done" &&
    (["paused", "partial", "cancelled", "failed"].includes(outcome ?? "") ||
      (!!progress && progress.completed < progress.total));
  const lastEvent = job?.events?.at(-1)?.at;
  const active = starting || running || !!status?.blocking_href;
  useEffect(() => {
    onActivityChange?.(active);
  }, [active, onActivityChange]);

  const update = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const response = await fetch("/api/enrichment", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok)
        throw new Error(
          "Couldn’t check weekly analysis. Progress will retry automatically.",
        );
      const next = (await response.json()) as AnalysisStatus;
      if (request === sequence.current) {
        setStatus(next);
        setPollError("");
      }
    } catch (e) {
      if (request === sequence.current) setPollError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void update();
    const timer = window.setInterval(
      () => void update(),
      running ? 2000 : 30000,
    );
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      sequence.current++;
    };
  }, [running, update]);
  useEffect(() => {
    if (activity.current && followingLog)
      activity.current.scrollTop = activity.current.scrollHeight;
  }, [lastEvent, followingLog]);
  useEffect(() => {
    if (pending) credential.current?.focus();
  }, [pending]);

  async function act(
    action: "start" | "resume" | "download" | "cancel" | "evidence",
  ) {
    if (
      submitting.current ||
      (["start", "resume"].includes(action) && !status?.enabled) ||
      (["start", "resume"].includes(action) && datasetRunning) ||
      (["start", "resume"].includes(action) && running) ||
      (action === "cancel" && (!job || job.cancel_requested))
    )
      return;
    if (status?.mode === "token" && !token.trim()) {
      setPending(action);
      return;
    }
    submitting.current = true;
    setStarting(action === "start" || action === "resume");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        ["start", "resume"].includes(action)
          ? "/api/enrichment"
          : action === "cancel"
            ? "/api/enrichment/cancel"
            : action === "evidence"
              ? "/api/enrichment?download=evidence"
              : "/api/enrichment?download=results",
        {
          method: ["start", "resume", "cancel"].includes(action)
            ? "POST"
            : "GET",
          headers: {
            ...(["start", "resume", "cancel"].includes(action)
              ? { "Content-Type": "application/json" }
              : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          ...(["start", "resume"].includes(action)
            ? { body: JSON.stringify({ action }) }
            : action === "cancel"
              ? { body: JSON.stringify({ job_id: job!.id }) }
              : {}),
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        const body = await response.json();
        throw new Error(
          body.error ?? "Weekly analysis request failed. Try again.",
        );
      }
      if (["start", "resume", "cancel"].includes(action)) {
        const next = (await response.json()) as Job;
        sequence.current++;
        setStatus((old) => (old ? { ...old, job: next } : old));
      } else {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download =
          action === "evidence"
            ? "weekly-flyer-evidence.json"
            : "weekly-flyer-analysis.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setToken("");
      setPending(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setStarting(false);
      setBusy(false);
    }
  }

  return (
    <section className="workflow-step" aria-labelledby="weekly-analysis-title">
      <div className="workflow-step__heading">
        <span className="workflow-step__number" aria-hidden="true">
          2
        </span>
        <h3 id="weekly-analysis-title">Analyze weekly flyer offers</h3>
        <InfoTip label="About weekly analysis">
          Reads active, non-expired offers in{" "}
          {ANALYSIS_CATEGORIES.map(categoryLabel).join(", ")}. Verified details
          are saved; uncertain fields need review. Weekly runs preserve manual
          edits and references. Analyze an item again to replace supported
          details. Runs locally on CPU; keep the app and computer running.
          Cancel keeps completed work. Resume retries unfinished or failed
          offers.
        </InfoTip>
      </div>
      <p>
        Optional: verify product details and check references in stored offers.
        You can analyze offers already loaded without downloading flyers again.
      </p>
      <p>Covers active offers across all stored locations in:</p>
      <ul
        className="category-list"
        aria-label="Categories included in weekly analysis"
      >
        {ANALYSIS_CATEGORIES.map((category) => (
          <li key={category}>
            <CategoryLabel category={category} />
          </li>
        ))}
      </ul>
      <p>
        Both the offer and its flyer must be active; ended, upcoming and undated
        offers are excluded.
      </p>
      {datasetRunning && (
        <p role="status">
          A data update is running. Wait for it to finish before starting or
          resuming analysis.
        </p>
      )}
      <div className="actions analysis-actions" aria-label="Analysis controls">
        <Button
          className="analysis-action--start"
          disabled={!status?.enabled || busy || running || datasetRunning}
          onClick={() => void act("start")}
        >
          Start Analysis
        </Button>
        {resumable && (
          <Button
            className="analysis-action--resume"
            disabled={
              !status?.enabled ||
              busy ||
              running ||
              !resumable ||
              datasetRunning
            }
            onClick={() => void act("resume")}
          >
            Resume Analysis
          </Button>
        )}
        {running && (
          <Button
            className="analysis-action--cancel"
            disabled={busy || !!job?.cancel_requested}
            onClick={() => void act("cancel")}
          >
            {job?.cancel_requested ? "Cancelling…" : "Cancel analysis"}
          </Button>
        )}
      </div>
      <p className="analysis-control-help">
        {running
          ? "Analysis is running. Cancel keeps completed work; wait for it to stop before starting or resuming."
          : resumable
            ? "Resume Analysis keeps completed work and retries unfinished or failed offers. Start Analysis begins a fresh run using the currently stored offers and keeps previous results."
            : hasRun
              ? "This week’s analysis is complete. Start Analysis creates a fresh run, including offers downloaded since the last run. Previous results and manual edits are kept."
              : "Start Analysis checks eligible offers already stored for this week. You can keep browsing while it runs."}
      </p>
      {!analysis && currentRun && (
        <p className="analysis-saved-progress">
          Saved run: {currentRun.completed.toLocaleString()} /{" "}
          {currentRun.total.toLocaleString()} processed.
        </p>
      )}
      {status?.blocking_href && (
        <a className="link-btn" href={status.blocking_href}>
          View running analysis
        </a>
      )}
      {(error || pollError) && (
        <p role="alert">
          {error || pollError}{" "}
          <button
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
      )}
      {!status ? (
        <p role="status">Checking local analysis availability…</p>
      ) : status.reason ? (
        <p role="status">{status.reason}</p>
      ) : null}
      {pending && (
        <form
          className="location-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(pending);
          }}
        >
          <label className="flyer-refresh-token">
            Analysis token
            <input
              ref={credential}
              type="password"
              autoComplete="off"
              value={token}
              required
              aria-describedby="analysis-token-help"
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <p id="analysis-token-help">
            Use the server’s refresh token. It is kept only in memory for this
            request.
          </p>
          <Button disabled={busy}>Continue</Button>{" "}
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setToken("");
              setPending(null);
            }}
          >
            Dismiss
          </button>
        </form>
      )}
      {job && (
        <div className="flyer-refresh-feedback">
          <p role="status">
            {job.cancel_requested
              ? "Cancellation requested. Stopping the current operation; completed results will be kept."
              : running && analysis?.current_item
                ? "Analysis in progress. You can keep browsing."
                : job.message}
          </p>
          {running && analysis?.current_item && (
            <div className="analysis-current-item">
              <span>
                {(
                  {
                    capture: "Opening original offer",
                    ocr: "Reading text with OCR",
                    llm: "Classifying and extracting",
                    validation: "Checking extracted data",
                  } as Record<string, string>
                )[job.stage] ?? "Processing offer"}
              </span>
              <a
                href={`/item/${analysis.current_item.item_id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {analysis.current_item.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <span>{analysis.current_item.merchant}</span>
              {analysis.current_item.source_url && (
                <a
                  href={analysis.current_item.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View original Flipp item
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          )}
          {analysis && (
            <>
              <progress
                value={analysis.completed}
                max={Math.max(1, analysis.total)}
                aria-label="Weekly offers processed"
              />
              <p aria-live="polite">
                {analysis.completed.toLocaleString()} /{" "}
                {analysis.total.toLocaleString()} processed ·{" "}
                {analysis.checked.toLocaleString()} passed evidence checks ·{" "}
                {analysis.flagged.toLocaleString()} flagged ·{" "}
                {analysis.errors.toLocaleString()} failed
                {!!analysis.skipped_count &&
                  ` · ${analysis.skipped_count.toLocaleString()} outside-scope or unsupported entries skipped`}
              </p>
              <p>
                {analysis.cache_hits.toLocaleString()} reused · Elapsed{" "}
                {duration(analysis.elapsed_seconds)}
                {running && analysis.remaining_seconds !== null
                  ? ` · Estimated remaining ${duration(analysis.remaining_seconds)}`
                  : ""}
              </p>
              <p>
                Week of {analysis.week}. Passing evidence checks does not verify
                category accuracy or approve a benchmark match.
              </p>
            </>
          )}
          {!!job.events?.length && (
            <div className="flyer-fetch-activity">
              <h3>Progress log</h3>
              <ol
                ref={activity}
                role="log"
                aria-label="Weekly analysis progression"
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
                    {event.message}
                  </li>
                ))}
              </ol>
              {!followingLog && (
                <button
                  className="link-btn"
                  onClick={() => setFollowingLog(true)}
                >
                  Jump to latest
                </button>
              )}
              <p>
                Latest 30 meaningful updates. The compact download includes the
                full activity history.
              </p>
            </div>
          )}
        </div>
      )}

      {(analysis || status?.run) && (
        <details className="quiet-details analysis-downloads">
          <summary>Results &amp; downloads</summary>
          <button
            className="link-btn"
            disabled={busy}
            onClick={() => void act("download")}
          >
            Download results &amp; log
          </button>
          <p>
            The standard download contains compact results and activity. This
            larger export also includes raw OCR, screenshots checksums and
            runtime settings.
          </p>
          <button
            className="link-btn"
            disabled={busy}
            onClick={() => void act("evidence")}
          >
            Download evidence (larger)
          </button>
        </details>
      )}
    </section>
  );
}
