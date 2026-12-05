"use client";

import Button from "./ui/Button";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import type { FlyerItem, Job, ItemProvenance } from "@/lib/types";
import { invalidateResults } from "@/lib/cache";
import { DATA_CHANGED } from "./useDatasetRefresh";
import ItemAnalysisSummary, { ItemAnalysisStages } from "./ItemAnalysisSummary";
import ItemAnalysisEvidence from "./ItemAnalysisEvidence";
import Thumb from "./Thumb";
import Icon from "./ui/Icon";
import AnalysisRecovery from "./AnalysisRecovery";
import {
  choiceKey,
  loadChoice,
  restoreReferenceSuggestions,
  saveChoice,
} from "@/lib/benchmark-display";
import {
  flushUserData,
  readUserValue,
  refreshUserData,
  subscribeUserData,
  userDataStatus,
} from "@/lib/user-data/client";
import { referenceArea } from "@/lib/reference-geography";
import { analysisIneligibility } from "@/lib/analysis-eligibility";
import { hasNewerAttempt } from "@/lib/item-analysis-presentation";
import { thumbSrc } from "@/lib/format";

type Status = {
  enabled: boolean;
  mode: "local" | "token" | "disabled";
  reason: string;
  blocking_href?: string;
  job: Job | null;
  run?: { status: string } | null;
  referenceReplacement?: {
    status: "pending" | "updated" | "confirmed" | "kept";
    reason?: string;
  };
};
const stages: Record<string, string> = {
  checking: "Preparing analysis",
  inventory: "Selecting the offer",
  capture: "Opening the original offer",
  ocr: "Reading offer text",
  llm: "Extracting details",
  reference: "Classifying the reference",
  validation: "Checking details",
  cancelled: "Analysis",
  paused: "Analysis",
  selection: "Checking the offer",
  price: "Price",
  category: "Category",
};
const outcomes: Record<string, string> = {
  running: "Started",
  succeeded: "Done",
  failed: "Didn't finish",
  cancelled: "Cancelled",
  paused: "Paused",
  skipped: "Skipped",
};
function resultKey(provenance?: ItemProvenance) {
  const a = provenance?.automatic;
  return a && ["extracted", "needs_review"].includes(a.status)
    ? (a.extracted_at ?? a.updated_at)
    : "";
}
export default function ItemExtractionHistory({
  item,
  postal = "",
  province = "",
}: {
  item: FlyerItem;
  postal?: string;
  province?: string;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(item);
  const ineligibleReason = analysisIneligibility(current);
  const [status, setStatus] = useState<Status | null>(null);
  const [activityPage, setActivityPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [token, setToken] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const active = useRef(false),
    blocked = useRef(false),
    inFlight = useRef(false);
  const polling = useRef<Promise<void> | null>(null);
  const latest = useRef(resultKey(item.provenance));
  const mounted = useRef(true);
  const referenceKey = choiceKey(current);
  const rawChoice = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(referenceKey),
    () => null,
  );
  const choice = rawChoice ? loadChoice(referenceKey) : null;
  const removedReference =
    !!choice && !choice.productId && choice.referenceMode !== "automatic";
  const manualReference =
    !!choice?.productId && choice.referenceMode !== "automatic";
  function restoreSuggestions(manual = false) {
    const currentChoice = loadChoice(referenceKey);
    const restored = restoreReferenceSuggestions(currentChoice);
    if (restored === currentChoice) return true;
    const identity = current.product_correction?.identity;
    return saveChoice(
      referenceKey,
      restored,
      manual && identity ? { itemId: current.item_id, identity } : undefined,
    );
  }
  useEffect(() => {
    setCurrent(item);
  }, [item]);
  const changed = useCallback(() => {
    invalidateResults();
    window.dispatchEvent(new Event(DATA_CHANGED));
    router.refresh();
  }, [router]);
  const update = useCallback(() => {
    if (polling.current) return polling.current;
    async function readActivity(): Promise<Status & { item?: FlyerItem }> {
      const res = await fetch("/api/items/" + item.item_id + "/analysis", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error ?? "Could not load item activity.");
      return body;
    }
    const read = async () => {
      let body = await readActivity();
      const running =
        !!body.job && ["queued", "running"].includes(body.job.status);
      let replacementResolved = false;
      if (
        body.referenceReplacement?.status === "pending" &&
        !running &&
        mounted.current
      ) {
        await flushUserData();
        if (!userDataStatus().pending) {
          await refreshUserData();
          body = await readActivity();
          replacementResolved = body.referenceReplacement?.status !== "pending";
        }
      }
      if (!mounted.current) return;
      const stillRunning =
        !!body.job && ["queued", "running"].includes(body.job.status);
      const key = resultKey(body.item?.provenance);
      const keepPolling =
        stillRunning || body.referenceReplacement?.status === "pending";
      if (!keepPolling) {
        // Let the profile commit before Overview recalculates its saved comparison.
        if (active.current || latest.current !== key || replacementResolved)
          changed();
        latest.current = key;
      }
      active.current = keepPolling;
      blocked.current = !!body.blocking_href;
      setStatus(body);
      setError("");
      if (body.item) setCurrent(body.item);
    };
    polling.current = read()
      .catch((error: Error) => {
        if (mounted.current) setError(error.message);
      })
      .finally(() => {
        polling.current = null;
      });
    return polling.current;
  }, [item.item_id, changed]);
  useEffect(() => {
    mounted.current = true;
    void update();
    const timer = window.setInterval(() => {
      if (active.current || blocked.current) void update();
    }, 2000);
    const focus = () => void update();
    window.addEventListener("focus", focus);
    return () => {
      mounted.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [update]);
  const provenance = current.provenance;
  const history = (provenance?.history ?? []).filter(
    (event) => event.method === "ocr_llm",
  );
  const automatic = provenance?.automatic;
  const proposal = provenance?.proposal;
  const job = status?.job;
  const replacement = status?.referenceReplacement;
  const running = !!job && ["queued", "running"].includes(job.status);
  const lastActivityPage = Math.max(0, Math.ceil(history.length / 5) - 1);
  const currentActivityPage = Math.min(activityPage, lastActivityPage);
  const resumable =
    !running &&
    (job?.status === "failed" ||
      status?.run?.status === "running" ||
      ["failed", "cancelled", "partial", "paused"].includes(
        job?.analysis?.outcome ?? status?.run?.status ?? "",
      ));
  async function act(action: "restart" | "resume" | "cancel" | "clear") {
    if (inFlight.current) return;
    if (status?.mode === "token" && !token) {
      setError("Enter the action token first.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNote("");
    try {
      if (
        (action === "restart" && manualReference) ||
        ((action === "restart" || action === "resume") && removedReference)
      ) {
        await flushUserData();
        if (userDataStatus().pending || userDataStatus().conflict)
          throw new Error(
            "Save your reference changes before running analysis again.",
          );
      }
      const endpoint =
        action === "cancel"
          ? "/api/enrichment/jobs/" + job?.id + "/cancel"
          : "/api/items/" +
            item.item_id +
            (action === "clear" ? "/activity" : "/analysis");
      const res = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(
          action === "cancel"
            ? {}
            : {
                key: current.category_key,
                ...(action === "clear" ? {} : { action }),
                ...((action === "restart" || action === "resume") &&
                removedReference
                  ? { restoreRemovedReference: true }
                  : {}),
                ...(action === "restart"
                  ? {
                      postal: postal.replace(/\s/g, "").toUpperCase(),
                      province: referenceArea(province),
                    }
                  : {}),
              },
        ),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error ?? "This action could not finish.");
      setToken("");
      if (action === "clear") {
        if (body.item) setCurrent(body.item);
        setConfirmClear(false);
        setActivityPage(0);
        setNote("Activity cleared. Your price and AI results were kept.");
        changed();
      } else {
        active.current =
          ["queued", "running"].includes(body.status) ||
          body.referenceReplacement?.status === "pending";
        setStatus((old) =>
          old
            ? {
                ...old,
                job: body,
                referenceReplacement:
                  body.referenceReplacement ?? old.referenceReplacement,
              }
            : old,
        );
        if (body.referenceReplacementUnavailable)
          setNote(
            "Analysis started. The saved reference could not be queued for an update.",
          );
        if ((action === "restart" || action === "resume") && removedReference) {
          if (body.referenceRestorationPending) {
            setNote(
              "Analysis started. The reference will update after verification.",
            );
          } else {
            if (body.referenceRestored) await refreshUserData();
            // Keep the client path for older servers that do not record this step.
            const restored = body.referenceRestored ?? restoreSuggestions();
            setNote(
              restored
                ? "Analysis started with automatic reference suggestions."
                : "Analysis started. Your saved reference setting needs review.",
            );
          }
          changed();
        }
      }
      await polling.current;
      await update();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      id="extraction-history"
      className="extraction-history item-ai-workspace"
      aria-labelledby="extraction-history-title"
    >
      <header className="item-ai-header">
        <div className="item-ai-context">
          <Thumb
            src={thumbSrc(current)}
            category={current.category}
            name={current.name}
          />
          <div>
            <h2 id="extraction-history-title">AI results &amp; activity</h2>
            <strong>{current.name}</strong>
            <span>
              {current.merchant}
              {current.flyer_name ? ` · ${current.flyer_name}` : ""}
            </span>
          </div>
        </div>
      </header>
      <ItemAnalysisSummary item={current} job={job} replacement={replacement} />
      {manualReference && !running && (
        <p className="fineprint">
          Analyze again replaces your saved reference when it verifies a
          compatible match.
        </p>
      )}
      {removedReference && (
        <p className="notice">
          Reference removed. Analyze again checks the original flyer for a
          supported reference.{" "}
          <button
            className="link-btn"
            onClick={() => {
              if (restoreSuggestions(true)) {
                setNote(
                  "Automatic reference suggestions restored. Your quantity settings were kept.",
                );
                changed();
              } else
                setError(
                  "Your profile could not restore suggestions. Try again when it is available.",
                );
            }}
          >
            Use suggested reference
          </button>
        </p>
      )}
      <div
        className="actions analysis-actions"
        aria-label="Item analysis controls"
      >
        <Button
          className="analysis-action--start"
          disabled={busy || running || !status?.enabled || !!ineligibleReason}
          onClick={() => void act("restart")}
        >
          {running
            ? "Analyzing item…"
            : automatic
              ? "Analyze again"
              : "Analyze item"}
        </Button>
        {resumable && (
          <Button
            className="analysis-action--resume"
            disabled={busy || !status?.enabled || !!ineligibleReason}
            onClick={() => void act("resume")}
          >
            Resume analysis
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
        {current.item_url && (
          <a
            className="btn"
            href={current.item_url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="external" />
            Open original flyer offer
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      {status?.mode === "token" && (
        <label>
          Action token
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setError("");
            }}
          />
        </label>
      )}
      {ineligibleReason && <p className="fineprint">{ineligibleReason}</p>}
      {status &&
        !status.enabled &&
        status.reason &&
        (status.reason.includes("enrichment:setup") ? (
          <details className="quiet-details">
            <summary>Analysis setup needed</summary>
            <p className="fineprint">{status.reason}</p>
          </details>
        ) : (
          <p className="fineprint">{status.reason}</p>
        ))}
      {status?.blocking_href && (
        <a className="link-btn" href={status.blocking_href}>
          View running analysis
        </a>
      )}
      {!status && !error && <p role="status">Loading analysis controls…</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            className="link-btn"
            onClick={() => {
              setError("");
              void update();
            }}
          >
            Refresh status
          </button>
        </p>
      )}
      {note && <p role="status">{note}</p>}
      {job && (
        <div className="item-analysis-progress" aria-live="polite">
          {running && (
            <>
              <p>
                <strong>{stages[job.stage] ?? "Analyzing this offer"}</strong>
              </p>
              <progress aria-label="Item analysis progress" max={1} />
            </>
          )}
          <p>
            {job.cancel_requested
              ? "Stopping analysis. Saved work is kept."
              : job.message}
          </p>
        </div>
      )}
      {automatic?.status === "failed" && automatic.reason && (
        <details className="quiet-details">
          <summary>Why the attempt stopped</summary>
          <p className="fineprint">{automatic.reason}</p>
        </details>
      )}
      {automatic && <AnalysisRecovery itemId={item.item_id} onItem />}
      {(running || automatic || job) && (
        <ItemAnalysisStages
          item={current}
          job={job}
          replacement={replacement}
        />
      )}
      {replacement?.status === "pending" && (
        <p role="status" className="fineprint">
          Checking whether the saved reference can use this result.
        </p>
      )}
      {!running && replacement?.status === "kept" && replacement.reason && (
        <details className="quiet-details">
          <summary>Why the saved reference was kept</summary>
          <p className="fineprint">{replacement.reason}</p>
        </details>
      )}
      {proposal && !running && automatic?.status !== "running" && (
        <ItemAnalysisEvidence
          item={current}
          previous={hasNewerAttempt(provenance, job)}
        />
      )}
      <details className="quiet-details">
        <summary>Activity ({history.length})</summary>
        <button
          className="link-btn"
          disabled={
            busy || !history.length || !status || status.mode === "disabled"
          }
          onClick={() => setConfirmClear(true)}
        >
          Clear activity
        </button>
        {confirmClear && (
          <div className="notice">
            <p>
              Clear this offer’s activity, including entries on other pages?
              Your price, AI results and saved run logs will stay. New activity
              can appear while analysis runs.
            </p>
            <div className="actions analysis-actions">
              <Button
                className="analysis-action--cancel"
                disabled={busy}
                onClick={() => void act("clear")}
              >
                {busy ? "Clearing…" : "Clear listed activity"}
              </Button>
              <Button disabled={busy} onClick={() => setConfirmClear(false)}>
                Keep activity
              </Button>
            </div>
          </div>
        )}
        {history.length ? (
          <ol className="item-extraction-events" aria-label="Item activity">
            {history
              .slice(currentActivityPage * 5, currentActivityPage * 5 + 5)
              .map((event, index) => (
                <li key={event.at + "-" + index}>
                  <time dateTime={event.at}>
                    {new Date(event.at).toLocaleString("en-CA", {
                      timeZone: "America/Toronto",
                      dateStyle: "medium",
                      timeStyle: "medium",
                    })}
                  </time>
                  <span>
                    AI analysis · {stages[event.stage] ?? event.stage} ·{" "}
                    {outcomes[event.outcome] ?? event.outcome}
                  </span>
                  {event.message && (
                    <details className="quiet-details item-ai-event-details">
                      <summary>Event details</summary>
                      <p>{event.message.replaceAll("OCR/LLM", "AI")}</p>
                    </details>
                  )}
                </li>
              ))}
          </ol>
        ) : (
          <p>No activity yet.</p>
        )}
        {lastActivityPage > 0 && (
          <nav
            className="actions item-ai-activity-pagination"
            aria-label="Item activity pages"
          >
            <Button
              type="button"
              disabled={currentActivityPage === 0}
              onClick={() => setActivityPage(currentActivityPage - 1)}
            >
              Newer activity
            </Button>
            <span>
              {currentActivityPage + 1} / {lastActivityPage + 1}
            </span>
            <Button
              type="button"
              disabled={currentActivityPage === lastActivityPage}
              onClick={() => setActivityPage(currentActivityPage + 1)}
            >
              Older activity
            </Button>
          </nav>
        )}
      </details>
    </section>
  );
}
