"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { invalidateResults } from "@/lib/cache";
import type { FlyerItem } from "@/lib/types";
import { DATA_CHANGED } from "./useDatasetRefresh";

type Mode = "local" | "token" | "disabled";
export default function CategoryEditor({ item }: { item: FlyerItem }) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [current, setCurrent] = useState(item);
  const [selected, setSelected] = useState(
    item.category_basis === "manual" ? item.category : "auto",
  );
  const [mode, setMode] = useState<Mode | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setChecking(true);
    setError("");
    setMode(null);
    fetch(`/api/items/${item.item_id}/category`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setCurrent(body.item);
        setSelected(
          body.item.category_basis === "manual" ? body.item.category : "auto",
        );
        setMode(body.mode);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            (e as Error).message || "Could not load the category. Try again.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => controller.abort();
  }, [item.item_id, retry]);
  async function save(value = selected) {
    if (inFlight.current || !mode || mode === "disabled") return;
    if (
      value ===
      (current.category_basis === "manual" ? current.category : "auto")
    )
      return;
    if (mode === "token" && !token) {
      setMessage("Enter the editing token to save this category.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/items/${item.item_id}/category`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          category: value === "auto" ? null : value,
          key: current.category_key,
          expected:
            current.category_basis === "manual" ? current.category : null,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not save this category.");
      setCurrent(body.item);
      setToken("");
      setMessage(
        value === "auto"
          ? "Automatic category restored for everyone."
          : "Category updated for everyone.",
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
  return (
    <div className="category-editor">
      <form
        className="category-editor__form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        aria-busy={checking || saving}
      >
        <p className="font-semibold">Assign a category</p>
        <p className="fineprint">
          {current.category === "uncategorized"
            ? "This item has no category. Choose one below."
            : "Incorrect category? Choose the right one below to override it."}
        </p>
        <p className="fineprint">
          Automatic suggestion:{" "}
          {categoryLabel(current.suggested_category ?? current.category)}. Saved
          overrides apply to everyone. Changes save automatically for this flyer
          listing; other listings with the same product name are edited
          separately.
        </p>
        {checking ? (
          <p role="status">Loading category…</p>
        ) : (
          <>
            <label>
              Category
              <select
                className="select"
                aria-label="Category"
                value={selected}
                onChange={(event) => {
                  setSelected(event.target.value);
                  void save(event.target.value);
                }}
                disabled={saving || mode === null || mode === "disabled"}
              >
                <option value="auto">
                  Automatic:{" "}
                  {categoryLabel(
                    current.suggested_category ?? current.category,
                  )}
                </option>
                {CATEGORIES.map((category) => (
                  <option key={category.key} value={category.key}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            {mode === "disabled" ? (
              <p className="fineprint">
                Shared category editing is disabled on this server.
              </p>
            ) : null}
            {mode === "token" ? (
              <label>
                Editing token
                <input
                  className="select"
                  type="password"
                  aria-label="Editing token"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  onBlur={() => {
                    if (token && !error) void save();
                  }}
                  required
                />
                <span className="fineprint">
                  Use the server’s editing/refresh token. It is not saved in
                  your browser.
                </span>
              </label>
            ) : null}
          </>
        )}
        {error ? <p role="alert">{error}</p> : null}
        <div className="actions">
          {saving ? <p role="status">Saving category…</p> : null}
          {error ? (
            <button className="btn" type="submit" disabled={saving}>
              Retry save
            </button>
          ) : null}
          {error ? (
            <button
              className="btn"
              type="button"
              disabled={saving}
              onClick={() => setRetry((v) => v + 1)}
            >
              Reload category
            </button>
          ) : null}
        </div>
      </form>
      {message ? (
        <p className="fineprint" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
