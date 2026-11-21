"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { FlyerItem, ProductChange, ProductChangeEvent } from "@/lib/types";
import { categoryLabel } from "@/lib/categories";
import { choiceKey } from "@/lib/benchmark-display";
import { money } from "@/lib/format";
import {
  readUserValue,
  refreshUserData,
  subscribeUserData,
  userDataStatus,
} from "@/lib/user-data/client";
import { PROVINCE_KEY } from "@/lib/user-data/contract";
import type { ProductWriteMode } from "./ProductEditor";

const labels: Record<string, string> = {
  price: "Flyer price",
  quantity: "Quantity",
  name: "Product name",
  brand: "Brand",
  description: "Description",
  category: "Category",
  reference: "Price reference",
  reference_mode: "Reference selection",
  comparison_quantity: "Comparison quantity",
  comparison_basis: "Comparison price basis",
  comparison_assumption: "Comparison assumption",
  reference_match: "Match type",
  reference_area: "Reference area",
};
function ProductChanges({ changes }: { changes: ProductChange[] }) {
  const value = (field: string, detail: string | number | null) =>
    detail == null || detail === ""
      ? "None"
      : field === "price" && typeof detail === "number"
        ? money(detail)
        : field === "category"
          ? categoryLabel(String(detail))
          : String(detail);
  return (
    <ul className="product-changes">
      {changes.map((change) => (
        <li key={change.field}>
          <strong>
            {labels[change.field] ??
              (change.field.endsWith("_source")
                ? `${labels[change.field.slice(0, -7)] ?? change.field} source`
                : change.field)}
          </strong>
          <span className="product-change-values">
            <span>{value(change.field, change.before)}</span>
            <span aria-label="changed to">→</span>
            <span>{value(change.field, change.after)}</span>
          </span>
          {change.reason && <small>{change.reason}</small>}
        </li>
      ))}
    </ul>
  );
}

export default function ProductHistory({
  item,
  mode,
}: {
  item: FlyerItem;
  mode: ProductWriteMode;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(item.product_correction);
  const [personal, setPersonal] = useState<ProductChangeEvent[]>([]);
  const [personalError, setPersonalError] = useState("");
  const [limit, setLimit] = useState(12);
  const [confirmation, setConfirmation] = useState<{
    shared?: string;
    personal?: string;
    clear: boolean;
  }>();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const historyRequest = useRef<AbortController>(null);
  const shared = current?.history ?? [];
  const events = [...shared, ...personal].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );
  const canEditShared = mode !== "disabled" && !!current?.identity;
  const ready = useSyncExternalStore(
    subscribeUserData,
    () => userDataStatus().ready && !userDataStatus().pending,
    () => false,
  );
  const key = choiceKey(item);
  const comparison = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(key),
    () => null,
  );
  const area = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(PROVINCE_KEY),
    () => null,
  );
  const personalEndpoint = `/api/items/${item.item_id}/reference-history`;
  useEffect(
    () => setCurrent(item.product_correction),
    [item.product_correction],
  );
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    historyRequest.current = controller;
    refreshUserData()
      .then(() =>
        fetch(personalEndpoint, {
          cache: "no-store",
          signal: controller.signal,
        }),
      )
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (controller.signal.aborted) return;
        setPersonal(body.events);
        setPersonalError("");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setPersonalError("Your reference history could not be loaded.");
      });
    return () => controller.abort();
  }, [personalEndpoint, ready, item.product_correction, comparison, area]);

  async function remove() {
    if (!current?.identity || !confirmation || lock.current) return;
    historyRequest.current?.abort();
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      for (const [scope, event] of Object.entries({
        shared: confirmation.shared,
        personal: confirmation.personal,
      })) {
        if (!event) continue;
        const isPersonal = scope === "personal";
        const response = await fetch(
          isPersonal ? personalEndpoint : `/api/items/${item.item_id}/details`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              ...(!isPersonal && mode === "token" && token
                ? { Authorization: `Bearer ${token}` }
                : {}),
            },
            body: JSON.stringify({ key: current.identity, event }),
          },
        );
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (isPersonal) setPersonal(body.events);
        else setCurrent(body.item.product_correction);
      }
      setMessage(
        confirmation.clear
          ? "Change history cleared."
          : "History entry deleted.",
      );
      setConfirmation(undefined);
      setToken("");
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className="panel product-history"
      aria-labelledby="offer-history-heading"
    >
      <header className="reference-header">
        <h2 id="offer-history-heading">Product changes</h2>
        {(personal[0] || (canEditShared && shared[0])) && (
          <button
            className="link-btn"
            type="button"
            disabled={busy}
            onClick={() =>
              setConfirmation({
                shared:
                  canEditShared && shared[0]
                    ? `through:${shared[0].at}`
                    : undefined,
                personal: personal[0] ? `through:${personal[0].at}` : undefined,
                clear: true,
              })
            }
          >
            Clear history
          </button>
        )}
      </header>
      {confirmation && (
        <div
          className="notice product-history-confirm"
          role="group"
          aria-label="Confirm history deletion"
        >
          <p>
            {confirmation.clear
              ? !confirmation.shared && shared.length
                ? "Clear your reference history?"
                : "Clear the currently listed change history?"
              : "Delete this history entry?"}{" "}
            Current product details will stay.
          </p>
          {confirmation.shared && mode === "token" && (
            <label>
              History edit token
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </label>
          )}
          <div className="actions">
            <button
              className="btn"
              type="button"
              disabled={
                busy || (!!confirmation.shared && mode === "token" && !token)
              }
              onClick={() => void remove()}
            >
              {busy
                ? "Deleting…"
                : confirmation.clear
                  ? "Clear listed changes"
                  : "Delete entry"}
            </button>
            <button
              className="btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmation(undefined);
                setError("");
                setToken("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {personalError && <p role="alert">{personalError}</p>}
      <p className="sr-only" role="status">
        {message}
      </p>
      {events.length ? (
        <ol className="product-history-list">
          {events.slice(0, limit).map((event) => (
            <li key={event.id}>
              <div className="product-history-meta">
                <div>
                  <strong>
                    {event.actor === "ai" ? "AI analysis" : "Manual edit"}
                    {event.id.startsWith("personal:") &&
                      " · Reference settings"}
                  </strong>
                  <time dateTime={event.at} suppressHydrationWarning>
                    {new Date(event.at).toLocaleString("en-CA", {
                      timeZone: "America/Toronto",
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </div>
                <button
                  className="link-btn"
                  type="button"
                  disabled={
                    busy ||
                    (!event.id.startsWith("personal:") && !canEditShared)
                  }
                  onClick={() =>
                    setConfirmation({
                      [event.id.startsWith("personal:")
                        ? "personal"
                        : "shared"]: event.id,
                      clear: false,
                    })
                  }
                >
                  Delete entry
                </button>
              </div>
              <ProductChanges changes={event.changes} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">
          No product changes recorded for this flyer offer.
        </p>
      )}
      {events.length > limit && (
        <button
          className="link-btn"
          type="button"
          onClick={() => setLimit(limit + 12)}
        >
          Show older changes
        </button>
      )}
    </section>
  );
}
