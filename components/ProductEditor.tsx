"use client";

import Button from "./ui/Button";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { FlyerItem } from "@/lib/types";
import { invalidateResults } from "@/lib/cache";
import { DATA_CHANGED } from "./useDatasetRefresh";
import SaveFeedback from "./SaveFeedback";
import { storedQuantityProblem } from "@/lib/benchmark-display";
import { useItemEditorOpen } from "./ItemEditor";

export type ProductWriteMode = "local" | "token" | "disabled";

const fields = [
  { id: "name", label: "Product name", limit: 300 },
  { id: "description", label: "Description", limit: 2000 },
] as const;
type Field = (typeof fields)[number]["id"] | "quantity";

function flyerQuantity(item: FlyerItem) {
  if (item.product_correction?.quantity)
    return item.product_correction.quantity;
  const empty = { text: "", mode: "package" as const };
  if (storedQuantityProblem(item)) return empty;
  const basis = item.calc_basis ?? "";
  if (basis === "priced each") return { text: "1 each", mode: "rate" as const };
  if (basis === "dozen") return { text: "1 dozen", mode: "package" as const };
  const match = /^(?:package size|count) '([^']+)'$|^priced per (.+)$/.exec(
    basis,
  );
  const text = match?.[1] ?? match?.[2] ?? "";
  if (
    !/^\d+(?:\.\d+)?\s*(?:kg|g|lbs?|oz|ml|l|ea|each|ct|count|pcs?|pieces?|dozen)$/i.test(
      text,
    )
  )
    return empty;
  return { text, mode: match?.[2] ? ("rate" as const) : ("package" as const) };
}

function savedValues(item: FlyerItem) {
  const size = flyerQuantity(item);
  return {
    name: item.name,
    description: (item.description ?? "").replace(/\r\n?/g, "\n"),
    quantity: size.text,
    basis: size.mode,
  };
}

function editorState(item: FlyerItem) {
  const values = savedValues(item);
  return { saved: item, baseline: values, draft: values };
}

function changedFields({ draft, baseline }: ReturnType<typeof editorState>) {
  return {
    text: fields.filter(({ id }) => draft[id].trim() !== baseline[id].trim()),
    quantity:
      draft.quantity.trim() !== baseline.quantity ||
      (!!draft.quantity.trim() && draft.basis !== baseline.basis),
  };
}

export default function ProductEditor({
  item,
  mode,
}: {
  item: FlyerItem;
  mode: ProductWriteMode;
}) {
  const router = useRouter();
  const fieldPrefix = useId();
  const open = useItemEditorOpen();
  const [form, setForm] = useState(() => editorState(item));
  const { saved, draft } = form;
  const { text: changedText, quantity: quantityChanged } = changedFields(form);
  const dirty = !!changedText.length || quantityChanged;
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const loadRequest = useRef<AbortController>(null);
  const correction = saved.product_correction;
  const endpoint = `/api/items/${item.item_id}/details`;
  const disabled = mode === "disabled" || !correction?.identity;

  useEffect(() => {
    if (!open || dirty || busy) return;
    let pending: AbortController | undefined;
    async function refresh() {
      if (lock.current) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      loadRequest.current = controller;
      setLoadError("");
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (controller.signal.aborted || lock.current) return;
        setForm((current) => {
          const changes = changedFields(current);
          return changes.text.length || changes.quantity
            ? current
            : editorState(body.item);
        });
      } catch (error) {
        if (!controller.signal.aborted)
          setLoadError(
            (error as Error).message || "Could not load product details.",
          );
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(DATA_CHANGED, refresh);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener(DATA_CHANGED, refresh);
    };
  }, [
    endpoint,
    open,
    dirty,
    busy,
    item.product_correction?.identity,
    item.product_correction?.revision,
  ]);

  function updateDraft(update: Partial<typeof draft>) {
    setForm((current) => ({
      ...current,
      draft: { ...current.draft, ...update },
    }));
  }

  async function save(values: Partial<Record<Field, unknown>>) {
    if (disabled || !correction || lock.current) return;
    lock.current = true;
    loadRequest.current?.abort();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(mode === "token" && token
            ? { Authorization: `Bearer ${token}` }
            : {}),
        },
        body: JSON.stringify({
          key: correction.identity,
          revision: correction.revision,
          fields: values,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (!body.item)
        throw new Error("Reload the item to see its saved details.");
      setForm(editorState(body.item));
      setLoadError("");
      setToken("");
      window.dispatchEvent(new Event("flyer:saved"));
      invalidateResults();
      window.dispatchEvent(new Event(DATA_CHANGED));
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: Partial<Record<Field, unknown>> = Object.fromEntries(
      changedText.map(({ id }) => [id, draft[id]]),
    );
    if (quantityChanged)
      values.quantity = draft.quantity.trim()
        ? { text: draft.quantity, mode: draft.basis }
        : null;
    if (Object.keys(values).length) await save(values);
  }
  return (
    <form className="product-edit-form" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={disabled || busy}>
        <legend className="sr-only">Product text and quantity</legend>
        <div className="grid min-w-0 gap-1">
          <label htmlFor={`${fieldPrefix}-store`}>Store</label>
          <input
            id={`${fieldPrefix}-store`}
            className="input w-full"
            value={saved.merchant}
            readOnly
          />
        </div>
        {fields.map(({ id, label, limit }) => (
          <div className="grid min-w-0 gap-1" key={id}>
            <label htmlFor={`${fieldPrefix}-${id}`}>{label}</label>
            {id === "description" ? (
              <textarea
                id={`${fieldPrefix}-${id}`}
                className="input w-full"
                rows={2}
                maxLength={limit}
                value={draft[id]}
                onChange={(event) => updateDraft({ [id]: event.target.value })}
              />
            ) : (
              <input
                id={`${fieldPrefix}-${id}`}
                className="input w-full"
                type="text"
                required={id === "name"}
                maxLength={limit}
                value={draft[id]}
                onChange={(event) => updateDraft({ [id]: event.target.value })}
              />
            )}
          </div>
        ))}
        <div className="grid min-w-0 gap-1">
          <label htmlFor={`${fieldPrefix}-quantity`}>Flyer quantity</label>
          <input
            id={`${fieldPrefix}-quantity`}
            className="input w-full"
            type="text"
            placeholder="e.g. 500 g"
            maxLength={32}
            value={draft.quantity}
            onChange={(event) => updateDraft({ quantity: event.target.value })}
          />
        </div>
        <div className="grid min-w-0 gap-1">
          <label htmlFor={`${fieldPrefix}-basis`}>Quantity applies to</label>
          <select
            id={`${fieldPrefix}-basis`}
            className="select w-full"
            value={draft.basis}
            onChange={(event) =>
              updateDraft({
                basis: event.target.value === "rate" ? "rate" : "package",
              })
            }
          >
            <option value="package">Package at this price</option>
            <option value="rate">Advertised price per unit</option>
          </select>
        </div>
        {!correction?.quantity && saved.calc_basis && (
          <p className="fineprint">
            Current calculation uses {saved.calc_basis}.
          </p>
        )}
        {!saved.description &&
          saved.provenance?.proposal?.evidence?.verified_description && (
            <details>
              <summary>Verified flyer description</summary>
              <p className="fineprint whitespace-pre-line">
                {saved.provenance.proposal.evidence.verified_description}
              </p>
            </details>
          )}
        {mode === "token" && (
          <label>
            Product edit token
            <input
              className="input w-full"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
        )}
        <div className="actions">
          <Button
            variant="primary"
            type="submit"
            disabled={
              (!changedText.length && !quantityChanged) ||
              (mode === "token" && !token)
            }
          >
            Save product details
          </Button>
          {!!correction?.manual_fields.length && (
            <button
              className="link-btn"
              type="button"
              disabled={mode === "token" && !token}
              onClick={() =>
                void save(
                  Object.fromEntries(
                    correction.manual_fields.map((field) => [field, null]),
                  ),
                )
              }
            >
              Restore suggested details
            </button>
          )}
        </div>
      </fieldset>
      {disabled && (
        <p className="fineprint">
          Shared product editing is unavailable on this server.
        </p>
      )}
      <SaveFeedback
        message={message}
        error={error || loadError}
        saving={busy}
      />
    </form>
  );
}
