"use client";
import Button from "./ui/Button";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { FlyerItem } from "@/lib/types";
import { choiceKey, loadChoice, saveChoice } from "@/lib/benchmark-display";
import { invalidateResults } from "@/lib/cache";
import { money } from "@/lib/format";
import { DATA_CHANGED } from "./useDatasetRefresh";
import SaveFeedback from "./SaveFeedback";
import { useItemEditorOpen } from "./ItemEditor";

type Mode = "local" | "token" | "disabled";
export default function PriceEditor({
  item,
  resetOnly = false,
}: {
  item: FlyerItem;
  resetOnly?: boolean;
}) {
  const router = useRouter(),
    inFlight = useRef(false);
  const open = useItemEditorOpen();
  const loaded = useRef(false);
  const [current, setCurrent] = useState(item),
    [draft, setDraft] = useState(item.price?.toFixed(2) ?? ""),
    [mode, setMode] = useState<Mode | null>(null),
    [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false),
    [token, setToken] = useState(""),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    if (open && loaded.current) setRevision((value) => value + 1);
  }, [open]);
  useEffect(() => {
    if (inFlight.current) return;
    if (draft !== (current.price?.toFixed(2) ?? "")) {
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError("");
    setMode(null);
    fetch(`/api/items/${item.item_id}/price`, {
      cache: "no-store",
      signal: ac.signal,
    })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        return body;
      })
      .then((body) => {
        if (ac.signal.aborted) return;
        loaded.current = true;
        setCurrent(body.item);
        setDraft(body.item.price?.toFixed(2) ?? "");
        setMode(body.mode);
      })
      .catch((e) => {
        if (!ac.signal.aborted) setError((e as Error).message);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [item.item_id, item.price, item.price_key, item.price_basis, revision]);
  async function save(price: number | null) {
    if (inFlight.current || !mode || mode === "disabled") return;
    if (
      price !== null &&
      (!Number.isFinite(price) ||
        price <= 0 ||
        price > 100000 ||
        Math.abs(price * 100 - Math.round(price * 100)) > 1e-7)
    ) {
      setError(
        "Enter a positive price up to $100,000 with at most two decimal places.",
      );
      return;
    }
    const expected =
      current.price_override ??
      (current.price_basis === "manual" ? current.price : null);
    if (price !== null && price === current.price) return;
    if (
      price === expected &&
      (price === null || current.price_basis === "manual")
    )
      return;
    if (mode === "token" && !token) {
      setMessage(
        resetOnly
          ? "Enter the reset price token, then try again."
          : "Enter the editing token to save automatically.",
      );
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const personal = loadChoice(choiceKey(current));
      const res = await fetch(`/api/items/${item.item_id}/price`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ price, key: current.price_key, expected }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not save this price.");
      const carried =
        !personal ||
        saveChoice(choiceKey(body.item), { ...personal, benchmark: null });
      setCurrent(body.item);
      setDraft(body.item.price?.toFixed(2) ?? "");
      setToken("");
      setMessage(price === null ? "Source price restored." : "");
      window.dispatchEvent(new Event("flyer:saved"));
      if (!carried)
        setMessage(
          "Price saved. Your quantity preference could not be carried forward; review the package size.",
        );
      invalidateResults();
      window.dispatchEvent(new Event(DATA_CHANGED));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  const saveLatest = useRef(save);
  useEffect(() => {
    saveLatest.current = save;
  });
  useEffect(() => {
    if (
      loading ||
      saving ||
      error ||
      !mode ||
      mode === "disabled" ||
      draft === (current.price?.toFixed(2) ?? "")
    )
      return;
    const timer = setTimeout(
      () => void saveLatest.current(draft.trim() ? Number(draft) : NaN),
      600,
    );
    return () => clearTimeout(timer);
  }, [draft, token, mode, loading, saving, current.price, error]);
  if (resetOnly)
    return current.price_basis !== "manual" ? null : (
      <div className="source-price-reset" aria-busy={saving}>
        <Button
          type="button"
          disabled={saving || loading || !mode || mode === "disabled"}
          onClick={() => void save(null)}
        >
          {saving ? "Restoring price…" : "Use source price"}
        </Button>
        {mode === "token" && (
          <label>
            Reset price token
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
        )}
        {mode === "disabled" && (
          <p className="fineprint">
            Price editing is unavailable on this server.
          </p>
        )}
        <SaveFeedback error={error} saving={saving} message={message} />
      </div>
    );
  return (
    <div className="price-editor">
      <form
        className="price-editor__form"
        aria-busy={loading || saving}
        onSubmit={(e) => {
          e.preventDefault();
          void save(draft.trim() ? Number(draft) : NaN);
        }}
      >
        <p className="fineprint">
          Source flyer price:{" "}
          {current.source_price == null
            ? "Not stated"
            : money(current.source_price)}
          {current.pre_price_text || current.post_price_text
            ? ` · ${[current.pre_price_text, current.post_price_text].filter(Boolean).join(" ")}`
            : ""}
          .
        </p>
        {loading ? (
          <p role="status">Loading price…</p>
        ) : (
          <>
            <label>
              Flyer price ($)
              <input
                className="input w-full"
                type="number"
                inputMode="decimal"
                min="0.01"
                max="100000"
                step="0.01"
                required
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setError("");
                  setMessage("");
                }}
                onBlur={() => {
                  if (draft !== (current.price?.toFixed(2) ?? ""))
                    void save(draft.trim() ? Number(draft) : NaN);
                }}
                disabled={saving || mode === null || mode === "disabled"}
              />
            </label>
            {mode === "token" && (
              <label>
                Price editing token
                <input
                  className="input w-full"
                  type="password"
                  aria-label="Price editing token"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value);
                    setError("");
                  }}
                  onBlur={() => {
                    if (token && !error)
                      void save(draft.trim() ? Number(draft) : NaN);
                  }}
                />
                <span className="fineprint">
                  Use the server’s editing/refresh token. It is never stored in
                  your browser.
                </span>
              </label>
            )}
            {mode === "disabled" && (
              <p className="fineprint">
                Shared price editing is disabled on this server.
              </p>
            )}
            <div className="actions">
              {current.price_basis === "manual" ? (
                <button
                  className="link-btn"
                  type="button"
                  disabled={saving || !mode || mode === "disabled"}
                  onClick={() => void save(null)}
                >
                  Restore source price
                </button>
              ) : null}
            </div>
          </>
        )}
        {error && (
          <div>
            <SaveFeedback error={error} />
            <button
              className="link-btn"
              type="submit"
              disabled={saving || loading}
            >
              Retry save
            </button>{" "}
            <button
              className="link-btn"
              type="button"
              disabled={saving || loading}
              onClick={() => setRevision((v) => v + 1)}
            >
              Reload price
            </button>
          </div>
        )}
        {!error && <SaveFeedback saving={saving} message={message} />}
      </form>
    </div>
  );
}
