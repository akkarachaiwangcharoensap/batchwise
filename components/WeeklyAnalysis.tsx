"use client";
import Button from "./ui/Button";
import { ANALYSIS_CATEGORIES } from "@/lib/analysis-eligibility";

import Illustration from "./Illustration";
import StoreLogo from "./StoreLogo";
import Icon from "./ui/Icon";
import AnalysisResults from "./AnalysisResults";
import AnalysisSelection, { offerCount } from "./AnalysisSelection";
import type { AnalysisSelection as Selection } from "@/lib/analysis-selection";
import {
  activityLabel,
  type AnalysisOverview,
} from "@/lib/analysis-presentation";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/types";
import { currentFlyerWeek } from "@/lib/flyer-history";

import CategoryLabel from "./CategoryLabel";
import { categoryLabel } from "@/lib/categories";
import { flyerDates } from "./FlyerSelection";
import { DATA_CHANGED } from "./useDatasetRefresh";

interface AnalysisStatus {
  enabled: boolean;
  mode: string;
  reason: string;
  job: Job | null;
  run?: {
    selection?: Selection;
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
  visible = true,
}: {
  visible?: boolean;
  datasetRunning?: boolean;
  onActivityChange?: (active: boolean) => void;
}) {
  const [overview, setOverview] = useState<AnalysisOverview | null>(null);
  const [flyerChoice, setFlyerChoice] = useState<{
    fetch: string | null;
    ids: string[];
  } | null>(null);
  const [selectionOpen, setSelectionOpen] = useState(true);
  const [categories, setCategories] = useState<string[]>([
    ...ANALYSIS_CATEGORIES,
  ]);
  const [overviewError, setOverviewError] = useState("");
  const [overviewRetry, setOverviewRetry] = useState(0);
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
      job?.status === "failed" ||
      currentRun?.status === "running" ||
      (!!progress && progress.completed < progress.total));
  useEffect(() => {
    if (!visible) return;
    let stopped = false;
    let pending = false;
    const abort = new AbortController();
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch("/api/enrichment/overview", {
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok)
          throw new Error("Couldn’t read the offer overview. Try again.");
        const next = (await response.json()) as AnalysisOverview;
        if (!stopped) {
          setOverview(next);
          setOverviewError("");
        }
      } catch (error) {
        if (!stopped) setOverviewError((error as Error).message);
      } finally {
        pending = false;
      }
    }
    void load();
    const interval = window.setInterval(
      () => void load(),
      running ? 6000 : 30000,
    );
    window.addEventListener("focus", load);
    window.addEventListener(DATA_CHANGED, load);
    return () => {
      stopped = true;
      abort.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", load);
      window.removeEventListener(DATA_CHANGED, load);
    };
  }, [visible, running, overviewRetry]);
  const candidates = overview?.selectableFlyers;
  const selectedIds =
    flyerChoice && flyerChoice.fetch === (overview?.latestFetch ?? null)
      ? flyerChoice.ids.filter((id) =>
          candidates?.some((flyer) => flyer.id === id),
        )
      : (candidates ?? [])
          .filter((flyer) => flyer.recent)
          .map((flyer) => flyer.id);
  const selectedFlyers = (candidates ?? []).filter((flyer) =>
    selectedIds.includes(flyer.id),
  );
  const selectedOffers = candidates
    ? selectedFlyers.reduce(
        (total, flyer) => total + offerCount(flyer, categories),
        0,
      )
    : overview?.eligible;
  const selection: Selection | undefined = candidates
    ? { flyerIds: selectedIds, categories }
    : undefined;
  const savedSelection = job?.analysis_selection ?? currentRun?.selection;
  const savedProgress =
    overview?.resultWeek === week ? overview.resultProgress : null;
  const metrics = currentAnalysis ?? (!running ? savedProgress : null);
  const percent = metrics?.total
    ? Math.min(100, Math.round((metrics.completed / metrics.total) * 100))
    : 0;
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
    window.addEventListener(DATA_CHANGED, update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener(DATA_CHANGED, update);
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
    if (action === "start" && !overview) {
      setError("Wait for the stored flyer overview before starting analysis.");
      return;
    }
    if (
      action === "start" &&
      selection &&
      (!selection.flyerIds.length ||
        !selection.categories.length ||
        !selectedOffers)
    ) {
      setError(
        "Choose at least one flyer and category with active offers before starting.",
      );
      return;
    }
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
            ? {
                body: JSON.stringify({
                  action,
                  ...(action === "start" && selection ? { selection } : {}),
                }),
              }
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
        if (action === "start" || action === "resume") setSelectionOpen(false);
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
    <section
      className="settings-section offer-analysis"
      aria-labelledby="weekly-analysis-title"
    >
      <div className="guided-intro">
        <div>
          <span className="workflow-eyebrow">A closer look at your offers</span>
          <h2 id="weekly-analysis-title">Analyze weekly flyer offers</h2>
          <p>
            Read the original offer, check product details against the evidence,
            and look for a suitable reference price.
          </p>
          <p className="fineprint">
            Uses offers already downloaded. No need to fetch flyers again.
          </p>
        </div>
        <Illustration name="compare" loading="eager" />
      </div>
      <p className="workflow-note">
        Analysis checks product details and tries to assign a suitable
        Statistics Canada reference for monthly-price insight. Its product
        coverage is limited, so category and reference suggestions may be
        inaccurate.
      </p>
      <details className="quiet-details analysis-how-it-works">
        <summary>How analysis works</summary>
        <p>
          Checks include product names, quantities, prices and conditions.
          Statistics Canada averages include sales and promotions. Review the
          original offer and any proposed reference before relying on a
          comparison.
        </p>
        <ol
          className="analysis-explainer"
          aria-label="How offer analysis works"
        >
          <li>
            <Icon name="browse" />
            <strong>Read the offer</strong>
            <span>Open its source page and read the text and prices.</span>
          </li>
          <li>
            <Icon name="check" />
            <strong>Check the evidence</strong>
            <span>
              Compare suggested details with the flyer. Uncertain details need
              review.
            </span>
          </li>
          <li>
            <Icon name="trends" />
            <strong>Find a reference</strong>
            <span>
              Try to assign a matching Statistics Canada reference product for
              better price insight, alongside product, quantity and offer
              details.
            </span>
          </li>
        </ol>
      </details>
      <section
        className="analysis-section"
        aria-labelledby="analysis-scope-title"
      >
        <div className="analysis-section-heading">
          <h3 id="analysis-scope-title">1. Your analysis overview</h3>
          <span className="analysis-week">
            <Icon name="calendar" />
            Week of {week}
          </span>
        </div>
        {overviewError ? (
          <p role="alert">
            {overviewError}{" "}
            <button
              className="link-btn"
              onClick={() => setOverviewRetry((value) => value + 1)}
            >
              Retry overview
            </button>
          </p>
        ) : !overview ? (
          <p role="status">Counting eligible stored offers…</p>
        ) : null}
        {overview && (
          <>
            <dl className="analysis-metrics scope-metrics">
              {[
                ["Eligible offers", selectedOffers ?? overview.eligible],
                [
                  "Stores",
                  candidates
                    ? new Set(selectedFlyers.map((flyer) => flyer.merchant))
                        .size
                    : overview.stores.length,
                ],
                [
                  "Flyers",
                  candidates ? selectedFlyers.length : overview.flyers,
                ],
                ["Stored offers", overview.stored],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
            {candidates ? (
              <details
                className="quiet-details analysis-selection-disclosure"
                open={selectionOpen}
                onToggle={(event) => setSelectionOpen(event.currentTarget.open)}
              >
                <summary>
                  Stores, flyers &amp; categories{" "}
                  <span className="fineprint">
                    · {selectedIds.length} flyers selected
                  </span>
                </summary>
                <AnalysisSelection
                  flyers={candidates}
                  selected={selectedIds}
                  categories={categories}
                  onFlyersChange={(ids) =>
                    setFlyerChoice({ fetch: overview.latestFetch ?? null, ids })
                  }
                  onCategoriesChange={setCategories}
                  disabled={
                    busy ||
                    running ||
                    starting ||
                    datasetRunning ||
                    !!status?.blocking_href
                  }
                />
              </details>
            ) : (
              <div className="analysis-store-list">
                {overview.stores.map((store) => (
                  <span key={store.name}>
                    <StoreLogo name={store.name} src={store.logoUrl} />
                    <span>
                      {store.name}
                      <small>
                        {store.offers.toLocaleString()} eligible offers
                      </small>
                    </span>
                  </span>
                ))}
              </div>
            )}
            {selectedOffers === 0 && (
              <p className="workflow-note">
                No active offers match these choices. Select a stored flyer and
                category, or fetch current flyers and return here.
              </p>
            )}
          </>
        )}
        <details className="quiet-details analysis-scope-details">
          <summary>Supported categories &amp; excluded offers</summary>
          <p>
            Analysis uses active offers in the selected flyers and categories:
          </p>
          <ul
            className="category-list"
            aria-label="Categories included in weekly analysis"
          >
            {categories.map((category) => (
              <li key={category}>
                <CategoryLabel category={category} />
              </li>
            ))}
          </ul>
          <p>
            Both the offer and its parent flyer must be active. These groups are
            excluded before analysis. Date and unsupported-entry totals cover
            stored data; category totals reflect the selected flyers:
          </p>
          <ul className="exclusion-list">
            {[
              [
                "Expired",
                overview?.excluded.expired,
                "The offer or flyer has ended.",
              ],
              [
                "Upcoming",
                overview?.excluded.upcoming,
                "The offer or flyer has not started yet.",
              ],
              [
                "Missing or invalid dates",
                overview?.excluded.undated,
                "We cannot confirm that the offer is active.",
              ],
              [
                candidates
                  ? "Categories not selected"
                  : "Unsupported categories",
                candidates
                  ? selectedFlyers.reduce(
                      (total, flyer) =>
                        total +
                        Object.entries(flyer.offersByCategory).reduce(
                          (sum, [key, count]) =>
                            sum + (categories.includes(key) ? 0 : count),
                          0,
                        ),
                      0,
                    )
                  : overview?.excluded.unsupported_category,
                "These offers are outside your selected categories.",
              ],
              [
                "Other unsupported entries",
                overview?.excluded.non_product,
                "Promotional text, annotations or links without a supported product page.",
              ],
            ].map(([label, count, explanation]) => (
              <li key={label}>
                <strong>
                  {label}
                  {count !== undefined
                    ? ` · ${Number(count).toLocaleString()}`
                    : ""}
                </strong>
                <span>{explanation}</span>
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section
        className="analysis-section"
        aria-labelledby="analysis-start-title"
      >
        <h3 id="analysis-start-title">
          2. Start or pick up where you left off
        </h3>
        {datasetRunning && (
          <p role="status">
            A data update is running. Wait for it to finish before starting or
            resuming analysis.
          </p>
        )}
        <div
          className="actions analysis-actions"
          aria-label="Analysis controls"
        >
          <Button
            className="analysis-action--start"
            disabled={
              !status?.enabled ||
              !overview ||
              busy ||
              running ||
              datasetRunning ||
              selectedOffers === 0 ||
              (!!selection &&
                (!selection.flyerIds.length || !selection.categories.length))
            }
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
        {selection && (
          <p className="fineprint">
            Start Analysis uses {selectedIds.length} selected flyers and{" "}
            {categories.length} categories ({selectedOffers ?? 0} active
            offers). Resume Analysis continues the original saved selection
            {savedSelection
              ? `: ${savedSelection.flyerIds.length} flyers and ${savedSelection.categories.length} categories`
              : ""}
            .
          </p>
        )}
        {savedSelection && resumable && (
          <details className="quiet-details">
            <summary>Original selection for Resume Analysis</summary>
            <div className="saved-analysis-selection">
              <ul>
                {savedSelection.flyerIds.map((id) => {
                  const flyer = candidates?.find((flyer) => flyer.id === id);
                  return (
                    <li key={id}>
                      {flyer
                        ? `${flyer.merchant} · ${flyer.name} · ${flyerDates(flyer.validFrom, flyer.validTo)}`
                        : `Stored flyer ${id}`}
                    </li>
                  );
                })}
              </ul>
              <p>
                Categories:{" "}
                {savedSelection.categories.map(categoryLabel).join(", ")}
              </p>
            </div>
          </details>
        )}
        <p className="analysis-control-help">
          {running
            ? "Analysis is running. Cancel keeps completed work; wait for it to stop before starting or resuming."
            : resumable
              ? "Resume Analysis keeps completed work and continues each unfinished or failed offer from its saved step. An interrupted step starts again; earlier completed steps are reused. Start Analysis begins a fresh run using the currently stored offers and keeps previous results."
              : hasRun
                ? "This week’s analysis is complete. Start Analysis creates a fresh run, including offers downloaded since the last run. Previous results and manual edits are kept."
                : "Start Analysis checks eligible offers already stored for this week. You can keep browsing while it runs."}
        </p>
        {!running && !analysis && currentRun && (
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
          status.reason.includes("enrichment:setup") ? (
            <div className="workflow-note">
              <p role="status">
                Analysis needs a one-time setup on this computer. The person who
                manages it can install the local analysis tools.
              </p>
              <details className="quiet-details">
                <summary>Setup instructions</summary>
                <p>{status.reason}</p>
              </details>
            </div>
          ) : (
            <p role="status">{status.reason}</p>
          )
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
      </section>
      <section
        className="analysis-section"
        aria-labelledby="analysis-progress-title"
      >
        <h3 id="analysis-progress-title">3. Analysis progress</h3>
        {!metrics && !currentRun && !job && (
          <p>
            When you start, follow progress and completed results here. You can
            keep browsing while analysis runs.
          </p>
        )}
        {metrics && (
          <div className="analysis-progress-dashboard">
            <div className="analysis-progress-heading">
              <strong>{percent}% complete</strong>
              <span>
                {metrics.completed.toLocaleString()} of{" "}
                {metrics.total.toLocaleString()} offers processed
              </span>
            </div>
            <progress
              value={metrics.completed}
              max={Math.max(1, metrics.total)}
              aria-label="Weekly offers processed"
            />
            <dl className="analysis-metrics">
              {[
                ["Evidence checks passed", metrics.checked, "checks_passed"],
                ["Need review", metrics.flagged, "needs_review"],
                ["Failed", metrics.errors, "failed"],
                ["Skipped", metrics.skipped_count, "skipped"],
                ["Reused results", metrics.cache_hits, "reused"],
                ["Elapsed time", duration(metrics.elapsed_seconds), "elapsed"],
              ].map(([label, value, state]) => (
                <div key={label} data-status={state}>
                  <dt>
                    <Icon
                      name={
                        state === "checks_passed"
                          ? "check"
                          : state === "elapsed"
                            ? "history"
                            : "info"
                      }
                    />
                    {label}
                  </dt>
                  <dd>
                    {value === undefined
                      ? "Not recorded"
                      : value.toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="fineprint">
              Completion counts eligible offers processed. Skipped can also
              include entries excluded before processing.
            </p>
            {running && metrics.remaining_seconds != null && (
              <p className="fineprint">
                Estimated time remaining: {duration(metrics.remaining_seconds)}.
                Estimates can change between offers.
              </p>
            )}
          </div>
        )}
        {(metrics || job) && (
          <p className="workflow-note">
            <strong>Evidence is one part of the picture.</strong> Passing
            evidence checks means extracted details met the flyer checks. It
            does not measure category accuracy or approve a reference-price
            match. Review the offer and its comparison before relying on them.
          </p>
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
            {!!job.events?.length && (
              <div className="flyer-fetch-activity">
                <h4>Activity timeline</h4>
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
                  {job.events.map((event, index) => {
                    const human = activityLabel(event);
                    return (
                      <li
                        className="analysis-timeline-entry"
                        data-status={human.status}
                        key={`${event.at}-${index}`}
                      >
                        {event.merchant ? (
                          <StoreLogo
                            name={event.merchant}
                            src={
                              overview?.stores.find(
                                (store) => store.name === event.merchant,
                              )?.logoUrl
                            }
                          />
                        ) : (
                          <span className="timeline-icon">
                            <Icon
                              name={
                                human.status === "checks_passed"
                                  ? "check"
                                  : "info"
                              }
                            />
                          </span>
                        )}
                        <div>
                          <strong>{human.label}</strong>
                          {event.name && (
                            <a href={`/item/${event.item_id}`}>{event.name}</a>
                          )}
                          {event.merchant && <span>{event.merchant}</span>}
                          <time dateTime={event.at}>
                            {new Date(event.at).toLocaleTimeString("en-CA", {
                              timeZone: "America/Toronto",
                            })}
                          </time>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {!followingLog && (
                  <button
                    className="link-btn"
                    onClick={() => setFollowingLog(true)}
                  >
                    Jump to latest
                  </button>
                )}
                <p className="fineprint">
                  Latest 30 updates. Download Results &amp; Activity includes
                  the full activity history.
                </p>
                <details className="quiet-details">
                  <summary>Detailed technical logs</summary>
                  <ol className="technical-activity">
                    {job.events.map((event, index) => (
                      <li key={`${event.at}-${index}`}>
                        <time dateTime={event.at}>{event.at}</time> ·{" "}
                        {event.stage} · {event.message}
                      </li>
                    ))}
                  </ol>
                </details>
              </div>
            )}
          </div>
        )}
      </section>
      <section
        className="analysis-section"
        aria-labelledby="analysis-results-title"
      >
        <h3 id="analysis-results-title">4. Results &amp; downloads</h3>
        {overview && <AnalysisResults overview={overview} />}
        {!overview && (
          <p>Saved results will appear here when the overview is available.</p>
        )}
        {(analysis || status?.run || !!overview?.resultWeek) && (
          <div className="analysis-download-grid">
            <div>
              <Button
                icon="download"
                disabled={busy}
                onClick={() => void act("download")}
              >
                Download Results &amp; Activity
              </Button>
              <p>
                Summary results and the full activity history. A compact JSON
                file.
              </p>
            </div>
            <div>
              <Button
                icon="download"
                disabled={busy}
                onClick={() => void act("evidence")}
              >
                Download Detailed Evidence
              </Button>
              <p>
                Full technical data, OCR text, evidence checksums and diagnostic
                settings. A larger JSON file.
              </p>
            </div>
          </div>
        )}
      </section>
    </section>
  );
}
