"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalysisRecovery as Recovery } from "@/lib/analysis-recovery";
import type { Job } from "@/lib/types";
import { invalidateResults } from "@/lib/cache";
import Button from "./ui/Button";
import { DATA_CHANGED } from "./useDatasetRefresh";
import { CLARIFY_HASH } from "./ItemPageTabs";

export const recoveryStageLabels: Record<string, string> = {
  capture: "Open flyer",
  ocr: "Read text",
  llm: "Extract details",
  reference: "Find reference",
  validation: "Check evidence",
  application: "Save details",
};

export default function AnalysisRecovery({
  itemId,
  origin,
  onItem = false,
}: {
  itemId: number;
  origin?: { scope: "weekly" | "item"; snapshot: string };
  onItem?: boolean;
}) {
  const id = useId();
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  const lock = useRef(false);
  const draftEdited = useRef(false);
  const [open, setOpen] = useState(false);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [access, setAccess] = useState<{
    enabled: boolean;
    mode: string;
    reason: string;
  } | null>(null);
  const [text, setText] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const endpoint = `/api/items/${itemId}/analysis/recovery`;
  const query = origin
    ? `?scope=${origin.scope}&snapshot=${origin.snapshot}`
    : "";
  const running = !!job && ["queued", "running"].includes(job.status);
  const savedFields =
    recovery?.clarified_fields ?? recovery?.applied_fields ?? [];
  const changed = useCallback(() => {
    invalidateResults();
    window.dispatchEvent(new Event(DATA_CHANGED));
    router.refresh();
  }, [router]);

  useEffect(() => {
    if (!onItem) return;
    function reveal() {
      if (location.hash === CLARIFY_HASH) setOpen(true);
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [onItem]);

  function close() {
    setOpen(false);
    if (onItem && location.hash === CLARIFY_HASH) {
      const url = new URL(location.href);
      url.searchParams.set("tab", "analysis");
      url.hash = "";
      history.replaceState(null, "", url);
    }
    trigger.current?.focus({ preventScroll: true });
    trigger.current?.scrollIntoView({ block: "nearest" });
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    async function load() {
      try {
        const response = await fetch(endpoint + query, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(17000),
          ]),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setAccess(body);
        setRecovery(body.recovery);
        if (!draftEdited.current) setText(body.recovery?.clarification ?? "");
        if (!body.recovery)
          setLoadError(
            body.reason ??
              "No current saved analysis exists. Analyze the item again.",
          );
      } catch (error) {
        if (!controller.signal.aborted) {
          setRecovery(null);
          setLoadError(
            error instanceof DOMException && error.name === "TimeoutError"
              ? "Checking saved analysis took too long."
              : (error as Error).message,
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [open, endpoint, query, loadAttempt]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!running || !job) return;
    const controller = new AbortController();
    let pending = false;
    async function poll() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(`/api/jobs/${job!.id}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const next = await response.json();
        if (!response.ok) throw new Error(next.error);
        if (!["queued", "running"].includes(next.status)) {
          try {
            const response = await fetch(endpoint + query, {
              cache: "no-store",
              signal: controller.signal,
            });
            const state = await response.json();
            if (state.recovery) {
              setRecovery(state.recovery);
              setAccess(state);
            }
          } catch {
            // Keep the known outcome visible if the follow-up read is unavailable.
          }
          if (["failed", "cancelled"].includes(next.status)) {
            setError(next.message);
            setNote("");
          } else {
            setError("");
            setNote(next.message);
          }
          changed();
        }
        setJob(next);
      } catch (error) {
        if (!controller.signal.aborted)
          setError(
            `Could not refresh progress. ${String((error as Error).message)}`,
          );
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [running, job?.id, endpoint, query, changed]);

  async function retry(save: boolean) {
    if (!recovery || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNote("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          key: recovery.key,
          scope: recovery.scope,
          snapshot: recovery.snapshot,
          revision: recovery.revision,
          clarification: save ? text : recovery.clarification,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json();
      // Reload the saved revision even if enqueue failed, without discarding the draft.
      if (body.saved) {
        draftEdited.current = false;
        try {
          const current = await fetch(endpoint + query, {
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          });
          const state = await current.json();
          if (state.recovery) {
            setRecovery(state.recovery);
            setText(state.recovery.clarification);
          }
        } catch {
          // A status-read failure must not hide a successfully queued retry.
          setNote(
            "Clarification saved. Reload before submitting another change.",
          );
        }
      }
      if (!response.ok)
        throw new Error(body.error ?? "Could not retry this product.");
      setToken("");
      setJob(body.job);
      setNote(
        ["queued", "running"].includes(body.job.status)
          ? "Analysis queued for this product. Your clarification will be used to update the saved details."
          : body.job.message,
      );
      changed();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="analysis-recovery">
      <Button
        ref={trigger}
        aria-expanded={open}
        aria-controls={onItem ? CLARIFY_HASH.slice(1) : id}
        onClick={() => {
          if (open) close();
          else setOpen(true);
          setError("");
        }}
      >
        Clarify this product
      </Button>
      <section
        ref={panel}
        id={onItem ? CLARIFY_HASH.slice(1) : id}
        aria-label="Correct or clarify analysis"
        className="analysis-recovery-panel"
        hidden={!open}
      >
        {loading && <p role="status">Loading saved analysis…</p>}
        {!loading && recovery?.phase && (
          <p className="analysis-recovery-context">
            <strong>
              {recoveryStageLabels[recovery.phase] ?? "Analysis"} needs another
              attempt
            </strong>
            {recovery.reason && <>. {recovery.reason}</>}
          </p>
        )}
        <p className="fineprint">
          Enter the corrected offer, such as “Pork shoulder, $2.30 per lb”. To
          override a specific field, put it on its own line using “Name:”,
          “Price: $2.30”, “Pricing unit: lb” or “Package size: 500 g”. Include
          any purchase conditions.
        </p>
        {!loading && recovery?.fresh && (
          <p className="fineprint">
            Your clarification will start a fresh analysis of this item.
          </p>
        )}
        {!onItem && (
          <a
            className="link-btn"
            href={`/item/${itemId}#edit-item`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Edit product details{" "}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
        <label htmlFor={`${id}-text`}>
          Clarification or corrected offer text
        </label>
        <textarea
          ref={input}
          id={`${id}-text`}
          className="input"
          rows={4}
          maxLength={2000}
          value={text}
          onChange={(event) => {
            draftEdited.current = true;
            setText(event.target.value);
          }}
          readOnly={busy || running}
          aria-describedby={`${id}-help`}
          placeholder="For example: Apples, one 500 g package for $2.99."
        />
        <p id={`${id}-help`} className="fineprint">
          Changes are shared for this offer and labelled as user clarification.
          Original flyer evidence is kept. Details that remain unclear still
          need review.
        </p>
        {!loading && recovery?.clarification_applied && !running && (
          <div className="analysis-recovery-outcome" role="status">
            <strong>
              {savedFields.length
                ? "Saved product details"
                : "No fields from this clarification were applied"}
            </strong>
            {!!savedFields.length && (
              <p>
                Saved or confirmed:{" "}
                {savedFields
                  .map(
                    (field) =>
                      ({
                        name: "product name",
                        quantity: "package size / pricing unit",
                        reference: "price reference",
                      })[field] ?? field,
                  )
                  .join(", ")}
                .
              </p>
            )}
            <p>
              Analysis includes your clarification.{" "}
              {recovery.review?.length
                ? "Some details still need review."
                : "No unresolved detail checks."}
            </p>
            {!!recovery.review?.length && (
              <details className="quiet-details">
                <summary>Details to review ({recovery.review.length})</summary>
                <ul>
                  {recovery.review.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {access?.mode === "token" && (
          <label>
            Action token
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
        )}
        {access && !access.enabled && !loadError && (
          <p className="fineprint">{access.reason}</p>
        )}
        {loadError && (
          <p role="alert">
            {loadError}{" "}
            <button
              className="link-btn"
              type="button"
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            >
              Check again
            </button>
          </p>
        )}
        <div className="actions">
          <Button
            variant="primary"
            disabled={
              !recovery ||
              !access?.enabled ||
              loading ||
              busy ||
              running ||
              !text.trim() ||
              (recovery.clarification_applied &&
                !recovery.review?.some((reason) =>
                  reason.includes("newer manual"),
                ) &&
                text.trim() === recovery.clarification.trim()) ||
              (access.mode === "token" && !token)
            }
            onClick={() => void retry(true)}
          >
            {busy ? "Saving…" : running ? "Analyzing…" : "Save & reanalyze"}
          </Button>
          {recovery &&
            (recovery.phase ||
              (recovery.revision && !recovery.clarification_applied)) && (
              <Button
                disabled={
                  !recovery ||
                  !access?.enabled ||
                  loading ||
                  busy ||
                  running ||
                  text !== recovery.clarification ||
                  (access.mode === "token" && !token)
                }
                onClick={() => void retry(false)}
              >
                {recovery.revision
                  ? "Retry saved clarification"
                  : "Retry failed step"}
              </Button>
            )}
          <Button onClick={close}>Close</Button>
        </div>
        {running && <p role="status">{job.message}</p>}
        {note && <p role="status">{note}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}
