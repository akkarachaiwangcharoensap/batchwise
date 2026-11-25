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
import LocalDate from "./LocalDate";
import CategoryLabel from "./CategoryLabel";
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
import { money } from "@/lib/format";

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
  const [limit, setLimit] = useState(15);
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
  const evidence = proposal?.evidence;
  const modelFields = evidence?.model_fields ?? proposal?.fields;
  const originalConditions = Array.isArray(evidence?.model_fields?.conditions)
    ? evidence.model_fields.conditions.filter(
        (term): term is string => typeof term === "string",
      )
    : [];
  const retainedConditions = Array.isArray(proposal?.fields.conditions)
    ? proposal.fields.conditions
    : [];
  const reportedConditions = [...new Set(originalConditions)];
  const job = status?.job;
  const replacement = status?.referenceReplacement;
  const running = !!job && ["queued", "running"].includes(job.status);
  const completed = !running && !!proposal && !!resultKey(provenance);
  const trace = history.filter(
    (event) =>
      !job?.started_at || Date.parse(event.at) >= Date.parse(job.started_at),
  );
  const steps = [
    {
      stage: "capture",
      title: "Open the original flyer",
      detail: evidence?.verified_title
        ? `Verified the source title “${evidence.verified_title}” against this offer.`
        : "The saved result has no verified source title.",
    },
    {
      stage: "ocr",
      title: "Read the flyer text",
      detail: evidence?.ocr_excerpt
        ? "Read text from the captured flyer. The OCR excerpt is in Suggested details."
        : "The saved result has no OCR excerpt.",
    },
    {
      stage: "llm",
      title: "Extract product details",
      detail:
        "The model returned a title, price, quantity, category, and any purchase conditions it found.",
    },
    {
      stage: "reference",
      title: "Check the price reference",
      detail:
        proposal?.reference?.status === "confirmed"
          ? `The model identified ${proposal.reference.family}. The catalog check supported ${proposal.reference.series}.`
          : proposal?.reference?.status === "review"
            ? `The model suggested ${proposal.reference.family}. The catalog check needs review.`
            : proposal?.reference?.status === "abstained"
              ? "The model found no supported product family."
              : proposal?.reference?.status === "no_candidates"
                ? "The catalog had no eligible reference family for the captured title."
                : "The reference classification was unavailable.",
    },
    {
      stage: "validation",
      title: "Check the evidence",
      detail: proposal?.issues.length
        ? `${proposal.issues.length} ${proposal.issues.length === 1 ? "detail needs" : "details need"} review. See Suggested details for each check.`
        : "The extracted details passed the flyer evidence checks.",
    },
  ];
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
      className="extraction-history"
      aria-labelledby="extraction-history-title"
    >
      <h2 id="extraction-history-title">AI results &amp; activity</h2>
      <p>
        {current.name} · {current.merchant}
      </p>
      <p className="fineprint">
        Analysis reads the original flyer. Review uncertain details before using
        them.
      </p>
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
      {status && !status.enabled && (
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
      {(running || automatic || job) && (
        <div className="analysis-result-summary">
          <h3>Run steps</h3>
          <ol className="analysis-steps">
            {steps.map((step) => {
              const event = trace.find((entry) => entry.stage === step.stage);
              const hasOutput =
                completed &&
                (step.stage !== "reference" || !!proposal.reference);
              const state =
                running && job.stage === step.stage
                  ? "In progress"
                  : hasOutput
                    ? step.stage === "validation" && !!proposal.issues.length
                      ? "Needs review"
                      : step.stage === "reference" &&
                          proposal.reference?.status === "unavailable"
                        ? "Stopped"
                        : "Complete"
                    : event?.outcome === "succeeded"
                      ? "Complete"
                      : event?.outcome === "failed"
                        ? "Stopped"
                        : running
                          ? "Waiting"
                          : "No result";
              return (
                <li key={step.stage}>
                  <div>
                    <strong>{step.title}</strong>
                    <span>{state}</span>
                  </div>
                  {hasOutput ? (
                    <p>{step.detail}</p>
                  ) : (
                    event?.message && <p>{event.message}</p>
                  )}
                </li>
              );
            })}
          </ol>
          {replacement?.status === "pending" && (
            <p role="status">
              Checking whether the saved reference can use this result.
            </p>
          )}
          {!running && replacement?.status === "kept" && (
            <p>{replacement.reason}</p>
          )}
        </div>
      )}
      {proposal && !running && (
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
              .
            </p>
          )}
          <div className="analysis-evidence">
            <h3>Flyer evidence</h3>
            <dl>
              <div>
                <dt>
                  {evidence?.verified_title
                    ? "Verified source title"
                    : "Stored flyer title"}
                </dt>
                <dd>{evidence?.verified_title || current.name}</dd>
              </div>
              {evidence?.verified_description && (
                <div>
                  <dt>Verified flyer description</dt>
                  <dd className="whitespace-pre-wrap">
                    {evidence.verified_description}
                  </dd>
                </div>
              )}
              <div>
                <dt>
                  {evidence?.verified_price
                    ? "Verified offer price"
                    : "Stored flyer price"}
                </dt>
                <dd>
                  {evidence?.verified_price
                    ? `$${evidence.verified_price.replace(/^\$/, "")}`
                    : current.source_price != null
                      ? money(current.source_price)
                      : "Unavailable"}
                </dd>
              </div>
              <div>
                <dt>Flyer quantity</dt>
                <dd>
                  {current.calc_basis
                    ?.replace(/^package size '(.+)'$/, "$1 package")
                    .replace(/^priced per (.+)$/, "Price per $1") ||
                    "No recorded size"}
                </dd>
              </div>
            </dl>
            {!!proposal.field_origins && (
              <ul
                className="fineprint list-inside list-disc"
                aria-label="Evidence corrections"
              >
                {Object.entries(proposal.field_origins)
                  .filter(
                    ([field]) =>
                      field !== "conditions" || !reportedConditions.length,
                  )
                  .map(([field, reason]) => (
                    <li key={field}>{reason}</li>
                  ))}
              </ul>
            )}
            {evidence?.ocr_excerpt && (
              <details>
                <summary>Show OCR excerpt</summary>
                <p className="fineprint whitespace-pre-wrap wrap-anywhere">
                  {evidence.ocr_excerpt}
                </p>
              </details>
            )}
            {current.item_url && (
              <a
                className="link-btn"
                href={current.item_url}
                target="_blank"
                rel="noreferrer"
              >
                Open original flyer offer
              </a>
            )}
            <h3>Model output</h3>
            <dl>
              {[
                { label: "Original model title", value: modelFields?.product },
                { label: "Price read by AI", value: modelFields?.price_text },
                {
                  label: "Quantity read by AI",
                  value: modelFields?.quantity_text,
                },
                {
                  label: "Category suggested by AI",
                  value: modelFields?.category,
                  category: true,
                },
              ].map(({ label, value, category }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {typeof value === "string" && value ? (
                      category ? (
                        <CategoryLabel category={value} />
                      ) : (
                        value
                      )
                    ) : (
                      "No value returned"
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <h3>Purchase conditions</h3>
            <p>
              {retainedConditions.length
                ? `${retainedConditions.length} purchase ${retainedConditions.length === 1 ? "condition" : "conditions"} found:`
                : "No purchase conditions found in the captured text."}
            </p>
            {retainedConditions.length > 0 && !reportedConditions.length && (
              <ul>
                {retainedConditions.map((term, index) => (
                  <li key={index}>{String(term)}</li>
                ))}
              </ul>
            )}
            {reportedConditions.length > 0 && (
              <ul className="list-inside list-disc">
                {reportedConditions.map((term) => {
                  const count = originalConditions.filter(
                    (entry) => entry === term,
                  ).length;
                  const kept = retainedConditions.includes(term);
                  return (
                    <li key={term}>
                      “{term}” ·{" "}
                      {count === 1
                        ? "reported once"
                        : `reported ${count} times`}
                      {" · "}
                      {kept
                        ? "retained once"
                        : /^(?:valid(?:e)?|valable|en vigueur)\b/i.test(term)
                          ? "excluded as a validity date"
                          : "excluded during validation"}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="fineprint">
              {evidence?.conditions_complete
                ? "Purchase-condition coverage was recorded for this capture."
                : "Check the original flyer for any other conditions."}
            </p>
          </div>
          {!!proposal.application?.confirmed?.length && (
            <p>
              Matched the recorded flyer details for{" "}
              {proposal.application.confirmed.join(", ")}.
            </p>
          )}
          {proposal.application?.reference_status === "review" && (
            <p>
              The final flyer and catalog checks could not verify a reference
              series.
            </p>
          )}
          {!!proposal.application?.review.length && (
            <div>
              <h3>Validation decisions</h3>
              <ul>
                {proposal.application.review.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          {!!proposal.issues.length && (
            <>
              <p>Things to check</p>
              <ul>
                {proposal.issues.map((issue, index) => (
                  <li key={index}>
                    {issue ===
                    "Product does not exactly agree with the verified source title."
                      ? "The model’s product name differs from the flyer title."
                      : issue ===
                          "Quantity lacks a supported explicit unit or contains ambiguous terms."
                        ? "The quantity read by AI is missing a clear unit."
                        : issue}
                  </li>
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
                  AI analysis · {stages[event.stage] ?? event.stage} ·{" "}
                  {outcomes[event.outcome] ?? event.outcome}
                </span>
                {event.message && (
                  <span>
                    {event.message
                      .replace(
                        /^(\d+) validation issue\(s\); human review required\..*$/,
                        (_, count: string) =>
                          count === "0"
                            ? "Flyer checks passed."
                            : `${count} ${count === "1" ? "detail needs" : "details need"} checking.`,
                      )
                      .replaceAll("OCR/LLM", "AI")}
                  </span>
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
