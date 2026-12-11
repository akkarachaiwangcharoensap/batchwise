"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalysisRecovery as Recovery } from "@/lib/analysis-recovery";
import type { Job } from "@/lib/types";
import { invalidateResults } from "@/lib/cache";
import { refreshUserData } from "@/lib/user-data/client";
import Button from "./ui/Button";
import Icon from "./ui/Icon";
import {
  clarificationGuidance,
  clarificationNextStep,
} from "@/lib/clarification-guidance";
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
  const [showGuidance, setShowGuidance] = useState(false);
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
  const referenceResult = recovery?.reference_result;
  const referenceUpdated =
    !!referenceResult &&
    ["updated", "confirmed"].includes(referenceResult.status);
  const referenceReview =
    !!referenceResult && ["review", "kept"].includes(referenceResult.status);
  const savedFields = [
    ...new Set([
      ...(recovery?.clarified_fields ?? recovery?.applied_fields ?? []).filter(
        (field) => field !== "reference" || !referenceReview,
      ),
      ...(referenceUpdated ? ["reference"] : []),
    ]),
  ];
  const onlyReference =
    referenceUpdated &&
    savedFields.length > 0 &&
    savedFields.every((field) => field === "reference");
  const sameDescription =
    !!recovery && text.trim() === recovery.clarification.trim();
  const retrySaved =
    sameDescription &&
    !!(
      recovery?.phase ||
      referenceReview ||
      (recovery?.revision && !recovery.clarification_applied)
    );
  const guidance =
    showGuidance &&
    !running &&
    !busy &&
    (!sameDescription || !recovery?.clarification_applied)
      ? clarificationGuidance(text)
      : "";
  const canSubmit =
    !!recovery &&
    !!access?.enabled &&
    !loading &&
    !busy &&
    !running &&
    (!!text.trim() || retrySaved) &&
    !(
      recovery.clarification_applied &&
      sameDescription &&
      !recovery.review?.some((reason) => reason.includes("newer manual")) &&
      !referenceReview
    ) &&
    (access.mode !== "token" || !!token);
  const changed = useCallback(() => {
    invalidateResults();
    void refreshUserData();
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
        if (
          body.recovery?.reference_result?.status === "pending" &&
          body.job?.id === body.recovery.reference_result.job_id &&
          ["queued", "running"].includes(body.job.status)
        )
          setJob(body.job);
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
    if (!recovery || lock.current || !canSubmit) return;
    setShowGuidance(true);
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
          ...(new URLSearchParams(location.search).get("province")
            ? { province: new URLSearchParams(location.search).get("province") }
            : {}),
          ...(new URLSearchParams(location.search).get("postal")
            ? { postal: new URLSearchParams(location.search).get("postal") }
            : {}),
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
      if (body.referenceWarning) setError(body.referenceWarning);
      setNote(
        ["queued", "running"].includes(body.job.status)
          ? "Description saved. Updating this product…"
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
        <form
          className="analysis-recovery-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) void retry(!retrySaved);
          }}
        >
          <div className="analysis-recovery-intro">
            <p className="fineprint">
              Describe the product in your own words. Add the price and size or
              pricing unit if known.
            </p>
          </div>
          {loading && <p role="status">Loading saved analysis…</p>}
          {!loading && recovery?.phase && (
            <details className="quiet-details">
              <summary>Previous update didn’t finish</summary>
              <p className="fineprint">
                {recoveryStageLabels[recovery.phase] ?? "Analysis"}:{" "}
                {recovery.reason || "Try again with your description."}
              </p>
            </details>
          )}
          <label htmlFor={`${id}-text`}>Product description</label>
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
            aria-describedby={`${id}-help${guidance ? ` ${id}-guidance` : ""}`}
            onBlur={() => setShowGuidance(true)}
            placeholder="These are navel oranges at $0.84 per pound."
          />
          <p id={`${id}-help`} className="fineprint">
            Your description takes priority for the details you provide. Updates
            are shared for this offer.
          </p>
          {text.length >= 1800 && (
            <p className="fineprint">
              {2000 - text.length} characters remaining.
            </p>
          )}
          <details className="quiet-details clarification-examples">
            <summary>Examples &amp; tips</summary>
            <p>“These are navel oranges at $0.84 per pound.”</p>
            <p>“Organic apples in a 500 g bag for $2.99.”</p>
            <p>
              “Boneless chicken thighs.” — a product-only correction is fine.
            </p>
            <p>
              “Compare with pork shoulder cuts.” — looks in Statistics Canada
              first, then your saved custom references.
            </p>
            <p className="fineprint">
              Use one product, one price and one size or pricing unit. Optional
              field labels such as “Name:”, “Price:”, “Package size:” and
              “Pricing unit:” still work.
            </p>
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
          </details>
          {!loading &&
            recovery?.clarification_applied &&
            sameDescription &&
            !running && (
              <div
                className="clarification-feedback analysis-recovery-outcome"
                data-tone={
                  recovery.review?.length ||
                  referenceReview ||
                  !savedFields.length
                    ? "review"
                    : "success"
                }
                role="status"
              >
                <Icon
                  name={
                    recovery.review?.length ||
                    referenceReview ||
                    !savedFields.length
                      ? "info"
                      : "check"
                  }
                />
                <div>
                  <strong>
                    {savedFields.length
                      ? onlyReference
                        ? "Reference selected"
                        : "Product updated"
                      : referenceReview
                        ? "Reference needs review"
                        : "More detail needed"}
                  </strong>
                  {!!savedFields.length && !onlyReference && (
                    <p>
                      Updated or confirmed:{" "}
                      {savedFields
                        .map(
                          (field) =>
                            ({
                              name: "product name",
                              quantity: "package size or pricing unit",
                              reference: "price reference",
                            })[field] ?? field,
                        )
                        .join(", ")}
                      .
                    </p>
                  )}
                  {referenceResult && referenceResult.status !== "pending" && (
                    <div className="clarification-reference-result">
                      {referenceResult.label && (
                        <p>
                          <strong>
                            {referenceResult.source === "custom"
                              ? "Custom estimate"
                              : "Statistics Canada"}
                            :
                          </strong>{" "}
                          {referenceResult.label}
                        </p>
                      )}
                      <p>
                        {!savedFields.length
                          ? referenceResult.reason.replace(
                              /^Reference needs review:\s*/,
                              "",
                            )
                          : referenceResult.reason}
                      </p>
                      {referenceReview && (
                        <a
                          href={
                            onItem
                              ? "#edit-reference"
                              : `/item/${itemId}#edit-reference`
                          }
                        >
                          Review reference
                        </a>
                      )}
                    </div>
                  )}
                  {recovery.review?.length ? (
                    <>
                      <p>{clarificationNextStep(recovery.review)}</p>
                      <details className="quiet-details">
                        <summary>
                          Remaining details ({recovery.review.length})
                        </summary>
                        <ul>
                          {recovery.review.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      </details>
                    </>
                  ) : !savedFields.length && !referenceResult ? (
                    <p>
                      Describe the product, such as “Navel oranges”, or include
                      one price and size.
                    </p>
                  ) : !referenceReview &&
                    savedFields.length &&
                    !onlyReference ? (
                    <p className="fineprint">No unresolved detail checks.</p>
                  ) : null}
                </div>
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
            <Button variant="primary" type="submit" disabled={!canSubmit}>
              {busy
                ? "Saving…"
                : running
                  ? "Updating…"
                  : retrySaved
                    ? text.trim()
                      ? "Retry update"
                      : "Retry analysis"
                    : "Update product"}
            </Button>
            <Button type="button" onClick={close}>
              Close
            </Button>
          </div>
          {guidance && (
            <div
              id={`${id}-guidance`}
              className="clarification-feedback"
              data-tone="hint"
              role="status"
            >
              <Icon name="info" />
              <p>{guidance}</p>
            </div>
          )}
          {running && (
            <p className="clarification-progress" role="status">
              {job.message}
            </p>
          )}
          {note && !running && !recovery?.clarification_applied && (
            <p role="status">{note}</p>
          )}
          {error && (
            <p className="clarification-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
