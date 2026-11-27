"use client";
import Icon from "@/components/ui/Icon";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { DatasetRefreshControl } from "./useDatasetRefresh";
import FlyerUpdateProgress from "./FlyerUpdateProgress";
import FlyerSelection, { flyerDates } from "./FlyerSelection";
import StoreLogo from "./StoreLogo";
import WorkflowSteps from "./WorkflowSteps";
import Illustration from "./Illustration";
import {
  FLYER_POSTAL_KEY,
  POSTAL_PATTERN,
  parseFlyerSelection,
  rememberFlyers,
  selectedFlyers,
  selectionKey,
  type FlyerCatalog,
  type FlyerSelection as SavedFlyerSelection,
} from "@/lib/flyer-selection";
import {
  readUserValue,
  writeUserValue,
  subscribeUserData,
  userDataStatus,
  serverUserDataStatus,
} from "@/lib/user-data/client";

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
  const profile = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  const [postalDraft, setPostalDraft] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [stores, setStores] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const fromPostal = (
    new URLSearchParams(browseFrom?.split("?")[1] ?? "").get("postal") ?? ""
  )
    .replace(/\s/g, "")
    .toUpperCase();
  const postal =
    postalDraft ??
    (fromPostal ||
      (profile.ready ? readUserValue(FLYER_POSTAL_KEY) : null) ||
      "");
  const normalizedPostal = postal.replace(/\s/g, "").toUpperCase();
  const validPostal = POSTAL_PATTERN.test(normalizedPostal);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  const [showToken, setShowToken] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const discoveryPending = useRef(false);
  const [choices, setChoices] = useState<{
    postal: string;
    catalog: FlyerCatalog;
    saved: SavedFlyerSelection;
    selected: string[];
  } | null>(null);
  const currentChoices = choices?.postal === normalizedPostal ? choices : null;
  const [followingLog, setFollowingLog] = useState(true);
  const tokenInput = useRef<HTMLInputElement>(null);
  const tokenReload = useRef(false);
  const job = status?.jobs.find((j) => j.dataset === "flyers");
  const averagesFailed = job?.flyer_result?.statscan_status === "failed";
  const averagesRecovered = averagesFailed && !!status?.datasets.statscan;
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
    !(validPostal
      ? (status.refresh.flyersPostal ?? status.refresh.flyers)
      : status.refresh.flyers);
  const waiting = (busy || running || blockedByAnalysis) && !updating;
  const needsToken = status?.refresh.mode === "token";
  const availability = !status
    ? "Checking refresh availability…"
    : unavailable
      ? status.refresh.reason ||
        (status.refresh.flyersPostal
          ? "Enter a Canadian postal code above to find nearby flyers."
          : "Flyer downloads are unavailable on this server. The person who manages it can enable updates.")
      : blockedByAnalysis && !updating
        ? "Analysis is starting or running. Wait for it to stop before updating flyers. You can keep browsing."
        : waiting
          ? "Another data update is running. You can keep browsing."
          : "";

  async function start(reload = false) {
    if (
      unavailable ||
      busy ||
      running ||
      blockedByAnalysis ||
      discoveryPending.current
    )
      return;
    if (needsToken && !token.trim()) {
      tokenReload.current = reload;
      setShowToken(true);
      tokenInput.current?.focus();
      return;
    }
    if (!currentChoices || reload || step === 0) {
      if (normalizedPostal && !validPostal) {
        setError("Enter a valid Canadian postal code, such as K1A 0B1.");
        return;
      }
      discoveryPending.current = true;
      setDiscovering(true);
      setError("");
      try {
        const params = new URLSearchParams(
          normalizedPostal ? { postal: normalizedPostal } : {},
        );
        const response = await fetch(`/api/datasets/flyers/catalog?${params}`, {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        });
        const body = await response.json();
        if (response.status === 401 && needsToken) {
          tokenReload.current = reload;
          setShowToken(true);
        }
        if (!response.ok)
          throw new Error(
            body.error || "Available flyers could not be loaded.",
          );
        const catalog = body as FlyerCatalog;
        let saved: SavedFlyerSelection = { stores: [], flyers: [] };
        const raw = readUserValue(selectionKey(catalog.locations));
        if (raw) {
          try {
            saved = parseFlyerSelection(raw);
          } catch {
            throw new Error(
              "Your saved flyer choices could not be read. Restore your personal data or clear this area's selection before continuing.",
            );
          }
        }
        const selected = selectedFlyers(catalog, saved);
        setStores([
          ...new Set(
            catalog.flyers
              .filter((f) => selected.includes(f.id))
              .map((f) => f.store),
          ),
        ]);
        if (validPostal && !writeUserValue(FLYER_POSTAL_KEY, normalizedPostal))
          throw new Error(
            "Your postal code could not be saved. Check your personal data connection and retry.",
          );
        setChoices({
          postal: normalizedPostal,
          catalog,
          saved,
          selected,
        });
        setStep(1);
        setShowToken(false);
      } catch (error) {
        setError((error as Error).message);
      } finally {
        discoveryPending.current = false;
        setDiscovering(false);
      }
      return;
    }
    if (step !== 3 || !currentChoices.selected.length) return;
    if (
      await refresh(
        "flyers",
        false,
        normalizedPostal || undefined,
        currentChoices.selected,
      )
    ) {
      setShowToken(false);
      setChoices(null);
      setStep(0);
    } else if (needsToken) {
      tokenReload.current = false;
      setShowToken(true);
    }
  }

  function saveSelection(selected: string[]) {
    if (!currentChoices) return;
    const saved = rememberFlyers(
      currentChoices.catalog,
      currentChoices.saved,
      selected,
    );
    if (
      !writeUserValue(
        selectionKey(currentChoices.catalog.locations),
        JSON.stringify(saved),
      )
    ) {
      setError(
        "Flyer choices could not be saved. Check your personal data connection and retry.",
      );
      return;
    }
    setChoices({ ...currentChoices, selected, saved });
  }

  return (
    <div className="flyer-refresh">
      <div className="guided-intro">
        <div>
          <span className="workflow-eyebrow">Your weekly shop starts here</span>
          <h2>Fresh flyers, your way</h2>
          <p>
            Find nearby stores, choose the flyers you want, and download just
            those offers.
          </p>
        </div>
        <Illustration name="flyers" loading="eager" />
      </div>
      <WorkflowSteps
        labels={["Postal code", "Stores", "Flyers", "Review & fetch"]}
        active={currentChoices ? step : 0}
        onSelect={setStep}
      />
      <form
        className="guided-fetch-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (step === 1 && currentChoices) setStep(2);
          else if (step === 2 && currentChoices) setStep(3);
          else void start();
        }}
      >
        <div className="guided-stage-heading">
          <span className="workflow-eyebrow">
            Step {(currentChoices ? step : 0) + 1} of 4
          </span>
          <h3 ref={heading} tabIndex={-1}>
            {
              [
                "Where do you shop?",
                "Choose your stores",
                "Choose your flyers",
                "Ready to fetch?",
              ][currentChoices ? step : 0]
            }
          </h3>
          <p>
            {
              [
                "Enter a Canadian postal code to find local stores and available flyers.",
                "Pick the stores you shop at. You can choose individual flyers next.",
                "Choose one or more flyers. Check the dates to include this week or an upcoming week.",
                "Check your selection below. Only these flyers will have their offers downloaded.",
              ][currentChoices ? step : 0]
            }
          </p>
        </div>
        {(!currentChoices || step === 0) && (
          <div className="postal-entry">
            <label htmlFor="fetch-postal">Postal code</label>
            <input
              id="fetch-postal"
              autoComplete="postal-code"
              placeholder="K1A 0B1"
              maxLength={7}
              value={postal}
              onChange={(e) => {
                setStep(0);
                setPostalDraft(e.target.value.toUpperCase());
                setError("");
              }}
              aria-describedby="fetch-postal-help"
              disabled={updating || discovering}
            />
            <p id="fetch-postal-help" className="fineprint">
              We remember this area for next time. Checking flyers downloads no
              products.
            </p>
          </div>
        )}
        {currentChoices && (step === 1 || step === 2) && (
          <FlyerSelection
            catalog={currentChoices.catalog}
            selected={currentChoices.selected}
            stores={stores}
            step={step}
            disabled={busy || running || blockedByAnalysis || discovering}
            onStoresChange={(next) => {
              const added = next.filter((store) => !stores.includes(store));
              const selected = currentChoices.catalog.flyers
                .filter(
                  (f) =>
                    next.includes(f.store) &&
                    (currentChoices.selected.includes(f.id) ||
                      added.includes(f.store)),
                )
                .map((f) => f.id);
              saveSelection(selected);
              setStores(next);
            }}
            onChange={saveSelection}
          />
        )}
        {currentChoices && step === 3 && (
          <div className="fetch-review">
            <div className="fetch-review__summary">
              <strong>{currentChoices.selected.length} flyers</strong>
              <span>
                {
                  new Set(
                    currentChoices.catalog.flyers
                      .filter((f) => currentChoices.selected.includes(f.id))
                      .map((f) => f.store),
                  ).size
                }{" "}
                stores ·{" "}
                {normalizedPostal ||
                  currentChoices.catalog.locations.join(", ")}
              </span>
            </div>
            <ul>
              {currentChoices.catalog.flyers
                .filter((f) => currentChoices.selected.includes(f.id))
                .map((f) => (
                  <li key={f.id}>
                    <StoreLogo name={f.merchant} src={f.logoUrl} />
                    <span>
                      <strong>{f.merchant}</strong> ·{" "}
                      {f.name || "Grocery flyer"}
                      <small>{flyerDates(f.validFrom, f.validTo)}</small>
                    </span>
                  </li>
                ))}
            </ul>
            <p className="workflow-note">
              Your selections are remembered. Existing offers and watchlists
              stay saved. Offer analysis is a separate step in the Offer
              Analysis tab.
            </p>
          </div>
        )}
        <div className="guided-stage-actions">
          {currentChoices && step > 0 && (
            <Button
              type="button"
              disabled={busy || running || discovering}
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
          )}
          <Button
            variant="primary"
            type="submit"
            disabled={
              unavailable ||
              busy ||
              running ||
              blockedByAnalysis ||
              discovering ||
              (!currentChoices && !validPostal && !status?.refresh.flyers) ||
              (!!currentChoices && step === 1 && !stores.length) ||
              (!!currentChoices &&
                (step === 2 || step === 3) &&
                !currentChoices.selected.length)
            }
            aria-describedby={
              availability && !error ? "flyer-refresh-availability" : undefined
            }
          >
            <Icon name={step === 3 ? "refresh" : "chevronRight"} />
            {updating
              ? "Fetching flyers…"
              : discovering
                ? "Finding nearby flyers…"
                : step === 1 && currentChoices
                  ? "Continue to flyers"
                  : step === 2 && currentChoices
                    ? `Review ${currentChoices.selected.length} ${currentChoices.selected.length === 1 ? "flyer" : "flyers"}`
                    : step === 3 && currentChoices
                      ? `Fetch selected flyers (${currentChoices.selected.length})`
                      : "Find stores & flyers"}
          </Button>
          {currentChoices && step > 0 && (
            <button
              className="link-btn"
              type="button"
              disabled={busy || running || blockedByAnalysis || discovering}
              onClick={() => void start(true)}
            >
              Check available flyers again
            </button>
          )}
        </div>
        <p className="fineprint">
          Last successful update:{" "}
          {lastSuccess ? formatDateTime(lastSuccess) : "No updates yet"}
        </p>
      </form>
      {showToken && needsToken && !unavailable ? (
        <form
          className="flyer-refresh-feedback"
          onSubmit={(e) => {
            e.preventDefault();
            void start(tokenReload.current);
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
              disabled={busy || running || blockedByAnalysis || discovering}
            >
              {currentChoices ? "Start update" : "Check available flyers"}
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
          data-failed={
            job.status === "failed" ||
            !!job.progress?.errors ||
            (averagesFailed && !averagesRecovered)
          }
        >
          <span
            className="update-badge"
            data-state={
              job.status === "done" &&
              (job.progress?.errors || (averagesFailed && !averagesRecovered))
                ? "warning"
                : job.status
            }
            role="status"
          >
            {job.status === "done"
              ? job.progress?.errors
                ? "Updated with errors"
                : averagesRecovered
                  ? "Flyers saved; averages now available"
                  : averagesFailed
                    ? "Flyers saved; averages unavailable"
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
            {averagesRecovered
              ? job.progress?.errors
                ? "Some flyer downloads failed. Monthly averages were loaded afterward; review the download counts and activity."
                : "Monthly averages were loaded after this flyer fetch. Review the current Statistics Canada status below."
              : job.message}
          </p>
          <FlyerUpdateProgress
            job={job}
            averagesRecovered={averagesRecovered}
          />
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
