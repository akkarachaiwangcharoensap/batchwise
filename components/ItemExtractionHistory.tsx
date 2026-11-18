"use client";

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
import LocalDate from "./LocalDate";
import { categoryLabel } from "@/lib/categories";
import {
  choiceKey,
  loadChoice,
  restoreReferenceSuggestions,
  saveChoice,
} from "@/lib/benchmark-display";
import { readUserValue, subscribeUserData } from "@/lib/user-data/client";

type Status = {
  enabled: boolean;
  mode: "local" | "token" | "disabled";
  reason: string;
  blocking_href?: string;
  job: Job | null;
  run?: { status: string } | null;
};
const stages: Record<string, string> = {
  checking: "Preparing analysis",
  inventory: "Selecting the offer",
  capture: "Opening the original offer",
  ocr: "Reading offer text",
  llm: "Extracting details",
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
export default function ItemExtractionHistory({ item }: { item: FlyerItem }) {
  const router = useRouter();
  const [current, setCurrent] = useState(item);
  const [status, setStatus] = useState<Status | null>(null);
  const [limit, setLimit] = useState(15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [token, setToken] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const active = useRef(false),
    blocked = useRef(false),
    inFlight = useRef(false);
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
  function restoreSuggestions() {
    const currentChoice = loadChoice(referenceKey);
    const restored = restoreReferenceSuggestions(currentChoice);
    if (restored === currentChoice) return true;
    return saveChoice(referenceKey, restored);
  }
  useEffect(() => {
    setCurrent(item);
  }, [item]);
  const changed = useCallback(() => {
    invalidateResults();
    window.dispatchEvent(new Event(DATA_CHANGED));
    router.refresh();
  }, [router]);
  const update = useCallback(async () => {
    try {
      const res = await fetch("/api/items/" + item.item_id + "/analysis", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body.error ?? "Could not load item activity.");
      if (!mounted.current) return;
      const running =
        !!body.job && ["queued", "running"].includes(body.job.status);
      const key = resultKey(body.item?.provenance);
      if ((active.current && !running) || latest.current !== key) changed();
      latest.current = key;
      active.current = running;
      blocked.current = !!body.blocking_href;
      setStatus(body);
      setError("");
      if (body.item) setCurrent(body.item);
    } catch (error) {
      if (mounted.current) setError((error as Error).message);
    }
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
  const history = provenance?.history ?? [];
  const automatic = provenance?.automatic;
  const proposal = provenance?.proposal;
  const job = status?.job;
  const running = !!job && ["queued", "running"].includes(job.status);
  const resumable =
    !running &&
    ["failed", "cancelled", "partial", "paused"].includes(
      job?.analysis?.outcome ?? status?.run?.status ?? "",
    );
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
        setNote("Activity cleared. Your price and AI results were kept.");
        changed();
      } else {
        active.current = ["queued", "running"].includes(body.status);
        setStatus((old) => (old ? { ...old, job: body } : old));
        if ((action === "restart" || action === "resume") && removedReference) {
          setNote(
            restoreSuggestions()
              ? "Analysis started. Automatic reference suggestions restored; your quantity settings were kept."
              : "Analysis started, but your profile could not restore reference suggestions. Use suggested reference when your profile is available.",
          );
          changed();
        }
      }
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
      className="extraction-history"
      aria-labelledby="extraction-history-title"
    >
      <h2 id="extraction-history-title">AI results &amp; activity</h2>
      <p>
        AI reads the original offer to suggest product details. It can make
        mistakes—check the flyer.
      </p>
      <p className="fineprint">
        Suggestions do not change your displayed price or category. If no
        Statistics Canada product matches, a suitable Custom reference can be
        selected automatically. Saved product selections take priority.
        Reanalyzing this item restores suggestions if you removed its reference.
      </p>
      {removedReference && (
        <p className="notice">
          You removed this item's reference. Analyze again or resume restores
          automatic suggestions.{" "}
          <button
            className="link-btn"
            onClick={() => {
              if (restoreSuggestions()) {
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
        <button
          className="btn analysis-action--start"
          disabled={
            busy ||
            running ||
            !status?.enabled ||
            current.category !== "produce"
          }
          onClick={() => void act("restart")}
        >
          {running
            ? "Analyzing item…"
            : automatic
              ? "Analyze again"
              : "Analyze item"}
        </button>
        {resumable && (
          <button
            className="btn analysis-action--resume"
            disabled={
              busy || !status?.enabled || current.category !== "produce"
            }
            onClick={() => void act("resume")}
          >
            Resume analysis
          </button>
        )}
        {running && (
          <button
            className="btn analysis-action--cancel"
            disabled={busy || !!job?.cancel_requested}
            onClick={() => void act("cancel")}
          >
            {job?.cancel_requested ? "Cancelling…" : "Cancel analysis"}
          </button>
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
      {current.category !== "produce" && (
        <p className="fineprint">
          AI analysis is available for Produce items only.
        </p>
      )}
      {status && !status.enabled && current.category === "produce" && (
        <p className="fineprint">{status.reason}</p>
      )}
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
              <progress
                aria-label="Item analysis progress"
                max={1}
                value={job.analysis?.completed ?? 0}
              />
            </>
          )}
          <p>
            {job.cancel_requested
              ? "Stopping analysis. Saved work is kept."
              : job.message}
          </p>
        </div>
      )}
      {automatic ? (
        <p>
          {automatic.status === "extracted"
            ? "AI suggestions are ready."
            : automatic.status === "needs_review"
              ? "AI suggestions are ready. Check the notes below."
              : automatic.status === "failed"
                ? "The last attempt couldn't finish. You can try again."
                : automatic.status === "cancelled"
                  ? "Analysis was cancelled. Saved work is kept."
                  : automatic.status === "skipped"
                    ? "This offer couldn't be analyzed. Check the original flyer."
                    : automatic.status === "running"
                      ? "Analysis is in progress."
                      : "The latest attempt has no completed result."}
          {automatic.updated_at && (
            <>
              {" "}
              Updated{" "}
              <LocalDate
                iso={automatic.updated_at}
                year
                timeZone="America/Toronto"
              />
              .
            </>
          )}
        </p>
      ) : (
        !running && <p>No AI results yet.</p>
      )}
      {automatic?.status === "failed" && automatic.reason && (
        <p className="fineprint">{automatic.reason}</p>
      )}
      {proposal && (
        <details className="quiet-details">
          <summary>Suggested details</summary>
          {proposal.extracted_at && (
            <p>
              Extracted{" "}
              <LocalDate
                iso={proposal.extracted_at}
                year
                timeZone="America/Toronto"
              />
              . Not applied automatically.
            </p>
          )}
          {!!proposal.field_origins && (
            <ul aria-label="Evidence corrections">
              {Object.entries(proposal.field_origins).map(([field, reason]) => (
                <li key={field}>{reason}</li>
              ))}
            </ul>
          )}
          <dl>
            {[
              "product",
              "category",
              "quantity_text",
              "price_text",
              "conditions",
            ].map((key) => (
              <div key={key}>
                <dt>
                  {
                    {
                      product: "Product",
                      category: "Category",
                      quantity_text: "Size / quantity",
                      price_text: "Price",
                      conditions: "Purchase conditions",
                    }[key]
                  }
                </dt>
                <dd>
                  {key === "category" &&
                  typeof proposal.fields[key] === "string"
                    ? categoryLabel(proposal.fields[key])
                    : Array.isArray(proposal.fields[key])
                      ? proposal.fields[key].join("; ") || "None detected"
                      : String(proposal.fields[key] ?? "Not detected")}
                </dd>
              </div>
            ))}
          </dl>
          {!!proposal.issues.length && (
            <>
              <p>Things to check</p>
              <ul>
                {proposal.issues.map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            </>
          )}
        </details>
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
              Clear the listed activity? Your price, AI results and saved run
              logs will stay. New activity can appear while analysis runs.
            </p>
            <div className="actions analysis-actions">
              <button
                className="btn analysis-action--cancel"
                disabled={busy}
                onClick={() => void act("clear")}
              >
                {busy ? "Clearing…" : "Clear listed activity"}
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setConfirmClear(false)}
              >
                Keep activity
              </button>
            </div>
          </div>
        )}
        {history.length ? (
          <ol className="item-extraction-events" aria-label="Item activity">
            {history.slice(0, limit).map((event, index) => (
              <li key={event.at + "-" + index}>
                <time dateTime={event.at}>
                  {new Date(event.at).toLocaleString("en-CA", {
                    timeZone: "America/Toronto",
                    dateStyle: "medium",
                    timeStyle: "medium",
                  })}
                </time>
                <span>
                  {event.method === "manual" ? "Manual edit" : "AI analysis"} ·{" "}
                  {stages[event.stage] ?? event.stage} ·{" "}
                  {outcomes[event.outcome] ?? event.outcome}
                </span>
                {event.message && (
                  <span>{event.message.replaceAll("OCR/LLM", "AI")}</span>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p>No activity yet.</p>
        )}
        {limit < history.length && (
          <button className="link-btn" onClick={() => setLimit((n) => n + 15)}>
            Show older activity
          </button>
        )}
      </details>
    </section>
  );
}
