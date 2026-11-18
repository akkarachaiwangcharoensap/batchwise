"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/types";
import { currentFlyerWeek } from "@/lib/flyer-history";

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

export default function WeeklyAnalysis() {
  const [status, setStatus] = useState<AnalysisStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [token, setToken] = useState("");
  const [pending, setPending] = useState<
    "start" | "resume" | "restart" | "download" | "cancel" | "evidence" | null
  >(null);
  const submitting = useRef(false);
  const sequence = useRef(0);
  const activity = useRef<HTMLOListElement>(null);
  const [followingLog, setFollowingLog] = useState(true);
  const credential = useRef<HTMLInputElement>(null);
  const job = status?.job;
  const running = !!job && ["queued", "running"].includes(job.status);
  const analysis = job?.analysis;
  const hasRun =
    analysis?.week === currentFlyerWeek() ||
    status?.run?.week === currentFlyerWeek();
  const resumable =
    !!hasRun &&
    (job?.status === "failed" ||
      job?.status === "cancelled" ||
      ["paused", "partial", "cancelled", "failed"].includes(
        status?.run?.status ?? analysis?.outcome ?? "",
      ));
  const lastEvent = job?.events?.at(-1)?.at;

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
    action: "start" | "resume" | "restart" | "download" | "cancel" | "evidence",
  ) {
    if (
      submitting.current ||
      (["start", "resume", "restart"].includes(action) && running) ||
      (action === "cancel" && (!job || job.cancel_requested))
    )
      return;
    if (status?.mode === "token" && !token.trim()) {
      setPending(action);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        ["start", "resume", "restart"].includes(action)
          ? "/api/enrichment"
          : action === "cancel"
            ? "/api/enrichment/cancel"
            : action === "evidence"
              ? "/api/enrichment?download=evidence"
              : "/api/enrichment?download=results",
        {
          method: ["start", "resume", "restart", "cancel"].includes(action)
            ? "POST"
            : "GET",
          headers: {
            ...(["start", "resume", "restart", "cancel"].includes(action)
              ? { "Content-Type": "application/json" }
              : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          ...(["start", "resume", "restart"].includes(action)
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
      if (["start", "resume", "restart", "cancel"].includes(action)) {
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
      setBusy(false);
    }
  }

  return (
    <section
      className="settings-section"
      aria-labelledby="weekly-analysis-title"
    >
      <h2 id="weekly-analysis-title">Analyze weekly flyer offers</h2>
      <p>
        Extract produce details from this week’s original offer pages using OCR
        and a small local model. Only items categorized as Produce are analyzed.
        You can keep browsing while it runs.
      </p>
      <p className="extraction-warning">
        Automatic classification and OCR/LLM extraction can be inaccurate or
        wrong. Check the original offer before using a proposal.
      </p>
      <div className="actions analysis-actions" aria-label="Analysis controls">
        <button
          className="btn analysis-action--start"
          disabled={!status?.enabled || busy || running || !!hasRun}
          onClick={() => void act("start")}
        >
          {running ? "Analysis running…" : "Start analysis"}
        </button>
        <button
          className="btn analysis-action--resume"
          disabled={!status?.enabled || busy || running || !resumable}
          onClick={() => void act("resume")}
        >
          Resume analysis
        </button>
        {running && (
          <button
            className="btn analysis-action--cancel"
            disabled={busy || !!job?.cancel_requested}
            onClick={() => void act("cancel")}
          >
            {job?.cancel_requested ? "Cancelling…" : "Cancel analysis"}
          </button>
        )}
        <button
          className="btn analysis-action--restart"
          disabled={!status?.enabled || busy || running || !hasRun}
          onClick={() => void act("restart")}
        >
          Restart analysis
        </button>
      </div>
      <p className="analysis-control-help">
        Resume keeps completed work. Restart captures and analyzes eligible
        offers again, preserving previous results.
        {running ? " Cancel the running analysis before starting over." : ""}
      </p>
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
          onSubmit={(e) => {
            e.preventDefault();
            void act(pending);
          }}
        >
          <label>
            Analysis token
            <input
              ref={credential}
              type="password"
              autoComplete="off"
              value={token}
              required
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <p>
            Use the server’s refresh token. It is kept only in memory for this
            request.
          </p>
          <button className="btn" disabled={busy}>
            Continue
          </button>{" "}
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

      <details className="quiet-details">
        <summary>Scope, timing &amp; saved results</summary>
        <p>
          Selects only Produce offers with supported item links from the current
          Thursday–Wednesday shopping week across all stores, honoring manual
          category corrections. Non-produce and unclassified items are excluded
          before capture or OCR. English/French OCR runs before a small CPU
          model extracts product, category, quantity, price and conditions.
          Promotional text, page labels and unpriced annotation entries are
          skipped with recorded reasons. Genuine produce entries without prices
          are retained for extraction. Older all-category runs require Restart
          analysis to use this produce-only scope.
        </p>
        <p>
          Results are suggestions to review; your prices, categories and saved
          reference choices are unchanged. When no Statistics Canada product
          matches, a suitable Custom reference can be used automatically.
          Analysis continues until all eligible offers are processed or you
          click Cancel analysis. Resume reuses completed evidence and extraction
          after cancellation or an interruption.
        </p>
        <p>
          No GPU is required. OCR and the local model run on CPU on macOS,
          Windows or Linux. If an offer exceeds the CPU time limit, its evidence
          is retained and the next offer continues. Resume retries failed
          offers.
        </p>
        <p>
          Individual offer failures do not stop analysis, even when several
          offers fail in a row. Analysis stops for critical worker errors such
          as unavailable storage, exhausted memory, or a capture/model runtime
          that cannot start safely.
        </p>
        <p>
          Thousands of offers can take hours in total on CPU. The estimate
          covers all remaining offers. Keeping this page open is optional; keep
          the local app and computer running.
        </p>
      </details>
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
