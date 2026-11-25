"use client";

import Button from "./ui/Button";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { invalidateResults } from "@/lib/cache";
import type { FlyerItem } from "@/lib/types";
import { DATA_CHANGED } from "./useDatasetRefresh";
import SaveFeedback from "./SaveFeedback";
import { useItemEditorOpen } from "./ItemEditor";
import InfoTip from "./InfoTip";
import CategoryIllustration from "./CategoryIllustration";

type Mode = "local" | "token" | "disabled";
export default function CategoryEditor({ item }: { item: FlyerItem }) {
  const router = useRouter();
  const open = useItemEditorOpen();
  const loaded = useRef(false);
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
    if (open && loaded.current) setRetry((value) => value + 1);
  }, [open]);
  useEffect(() => {
    if (inFlight.current) return;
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
        loaded.current = true;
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
  }, [
    item.item_id,
    item.category,
    item.category_basis,
    item.category_key,
    retry,
  ]);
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
            current.category_override ??
            (current.category_basis === "manual" ? current.category : null),
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not save this category.");
      setCurrent(body.item);
      setToken("");
      setMessage(value === "auto" ? "Automatic category restored." : "");
      window.dispatchEvent(new Event("flyer:saved"));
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
        {checking ? (
          <p role="status">Loading category…</p>
        ) : (
          <>
            <div>
              <div className="inline-flex items-center gap-1">
                <label htmlFor={`category-${item.item_id}`}>Category</label>
                <InfoTip label="About category edits">
                  Changes apply to this listing everywhere. Analyze the item
                  again to check the original flyer.
                </InfoTip>
              </div>
              <div className="category-editor__selection">
                <CategoryIllustration
                  category={
                    selected === "auto"
                      ? (current.suggested_category ?? current.category)
                      : selected
                  }
                  loading="eager"
                />
                <select
                  id={`category-${item.item_id}`}
                  className="select w-full"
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
              </div>
            </div>
            {mode === "disabled" ? (
              <p className="fineprint">
                Shared category editing is disabled on this server.
              </p>
            ) : null}
            {mode === "token" ? (
              <label>
                Editing token
                <input
                  className="input w-full"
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
        <SaveFeedback error={error} saving={saving} message={message} />
        <div className="actions">
          {error ? (
            <Button type="submit" disabled={saving}>
              Retry save
            </Button>
          ) : null}
          {error ? (
            <Button
              type="button"
              disabled={saving}
              onClick={() => setRetry((v) => v + 1)}
            >
              Reload category
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
