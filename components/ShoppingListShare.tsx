"use client";

import { useEffect, useState } from "react";
import DisclosureTitle from "./DisclosureTitle";
import type { PlannerState } from "@/lib/planner";
import type { FlyerItem } from "@/lib/types";
import { cartBenchmark } from "@/lib/cart";
import { choiceKey, loadChoice } from "@/lib/benchmark-display";
import { sameSavedOffer } from "@/lib/watchlist";
import { loadPrefs } from "@/lib/prefs";
import { readUserValue, subscribeUserData } from "@/lib/user-data/client";
import { PROVINCE_PREF } from "@/lib/reference-geography";
import { CUSTOM_PREFIX } from "@/lib/custom-references";
import { useCustomReferences } from "./CustomReferences";
import { customComparison } from "@/lib/custom-comparison";
import {
  CHECKLIST_FOOTNOTE,
  checklistMailto,
  checklistText,
  shoppingChecklist,
  shoppingProductDetails,
  shoppingEmail,
} from "@/lib/shopping-checklist";

export default function ShoppingListShare({ state }: { state: PlannerState }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [message, setMessage] = useState("");
  const [snapshot, setSnapshot] = useState<{
    items: FlyerItem[];
    generation: string | null;
    scopes: Record<number, string>;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [revision, setRevision] = useState(0);
  const [, redraw] = useState(0);
  const { references } = useCustomReferences();
  const ids = [
    ...new Set(
      state.lists
        .filter((g) => all || g.id === state.activeList)
        .flatMap((g) =>
          g.entries
            .filter((e) => completed || !e.checked)
            .flatMap((e) => (e.deal ? [e.deal.item_id] : [])),
        ),
    ),
  ].join(",");
  useEffect(() => subscribeUserData(() => redraw((n) => n + 1)), []);
  useEffect(() => {
    const refresh = () => setRevision((n) => n + 1);
    window.addEventListener("focus", refresh);
    window.addEventListener("flyer:datasets-changed", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("flyer:datasets-changed", refresh);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setSnapshot(null);
    setLookupError("");
    setChecking(true);
    async function load() {
      try {
        const prefs = new URLSearchParams(loadPrefs() ?? "");
        const values = ids ? ids.split(",") : [];
        const next = {
          items: [] as FlyerItem[],
          generation: null as string | null,
          scopes: {} as Record<number, string>,
        };
        for (let i = 0; i < values.length; i += 100) {
          const qs = new URLSearchParams({
            ids: values.slice(i, i + 100).join(","),
            postal: prefs.get("postal") || "",
            province:
              prefs.get("province") || readUserValue(PROVINCE_PREF) || "",
          });
          const response = await fetch(`/api/cart?${qs}`, {
            cache: "no-store",
            signal: AbortSignal.any([ac.signal, AbortSignal.timeout(15000)]),
          });
          if (!response.ok)
            throw new Error("Could not verify current product references.");
          const body = await response.json();
          if (i > 0 && next.generation !== body.generation)
            throw new Error("Reference data changed. Retry before exporting.");
          next.generation = body.generation;
          next.items.push(...body.items);
          Object.assign(next.scopes, body.scopes);
        }
        if (!ac.signal.aborted) setSnapshot(next);
      } catch (e) {
        if (!ac.signal.aborted)
          setLookupError(
            e instanceof Error ? e.message : "Could not verify references.",
          );
      } finally {
        if (!ac.signal.aborted) setChecking(false);
      }
    }
    void load();
    return () => ac.abort();
  }, [open, ids, revision]);
  const groups = shoppingChecklist(state, all, completed, (entry) => {
    const original = entry.deal;
    if (!original)
      return { store: "", details: shoppingProductDetails(null, null, "") };
    const fresh = snapshot?.items.find(
      (item) =>
        item.item_id === original.item_id && sameSavedOffer(original, item),
    );
    const item = fresh ?? original;
    const choice = loadChoice(choiceKey(item));
    const custom = choice?.productId.startsWith(CUSTOM_PREFIX);
    const b =
      custom && choice
        ? customComparison(
            item,
            choice,
            references.find((r) => r.id === choice.productId),
          )
        : fresh
          ? cartBenchmark(
              item,
              snapshot?.generation ?? null,
              snapshot?.scopes[item.item_id] ?? "CA",
            )
          : null;
    let availability = fresh ? "" : "Saved price · availability unverified";
    if (item.valid_to && Date.parse(item.valid_to) < Date.now())
      availability += `${availability ? " · " : ""}Expired offer`;
    else if (item.valid_from && Date.parse(item.valid_from) > Date.now())
      availability += `${availability ? " · " : ""}Upcoming offer`;
    const reason =
      choice && !choice.productId
        ? "Removed by you"
        : custom && !b
          ? "Custom reference deleted or unavailable"
          : choice && !custom && !b
            ? "Saved Statistics Canada reference needs refresh"
            : !fresh
              ? "Not verified — check the product before relying on a comparison"
              : "No reference selected";
    const details = shoppingProductDetails(item, b, availability, reason);
    return {
      store: item.merchant,
      details,
      emailPrice:
        item.price_display ||
        (item.price == null ? "Price not stated" : `$${item.price.toFixed(2)}`),
    };
  });
  const text = checklistText(groups);
  const mailto = checklistMailto(groups);
  const email = shoppingEmail(groups);
  const count = groups.reduce((n, group) => n + group.rows.length, 0);
  function download() {
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "grocery-shopping-list.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <details
        className="shopping-share-controls"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="disclosure-trigger">
          <DisclosureTitle>Print and share</DisclosureTitle>
        </summary>
        {open ? (
          <section
            className="shopping-share-panel"
            aria-label="Share shopping list"
          >
            <label>
              Groups
              <select
                className="select"
                value={all ? "all" : "current"}
                onChange={(e) => {
                  setAll(e.target.value === "all");
                  setMessage("");
                }}
              >
                <option value="current">Current group</option>
                <option value="all">All groups</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={completed}
                onChange={(e) => setCompleted(e.target.checked)}
              />{" "}
              Include completed items
            </label>
            <p>
              {count} item{count === 1 ? "" : "s"} · Prices, comparisons and
              expiry dates.
            </p>
            {checking ? (
              <p role="status">Checking product references…</p>
            ) : null}
            {lookupError ? (
              <p role="alert">
                {lookupError} Saved prices are labelled unverified.{" "}
                <button
                  className="link-btn"
                  type="button"
                  onClick={() => setRevision((n) => n + 1)}
                >
                  Retry reference check
                </button>
              </p>
            ) : null}
            <div className="reference-actions">
              <button
                type="button"
                className="reference-action reference-action--primary"
                disabled={!count || checking}
                onClick={() => window.print()}
              >
                Print / PDF
              </button>
              {count > 0 && !checking ? (
                <a className="reference-action" href={mailto}>
                  Email list
                </a>
              ) : null}
              <button
                className="reference-action"
                type="button"
                disabled={!count || checking}
                onClick={async () => {
                  try {
                    if (
                      !navigator.clipboard?.write ||
                      typeof ClipboardItem === "undefined"
                    )
                      throw new Error("Rich copy unavailable");
                    await navigator.clipboard.write([
                      new ClipboardItem({
                        "text/html": new Blob([email.html], {
                          type: "text/html",
                        }),
                        "text/plain": new Blob([email.text], {
                          type: "text/plain",
                        }),
                      }),
                    ]);
                    setMessage(
                      "Formatted email copied. Paste it into your email draft.",
                    );
                  } catch {
                    try {
                      await navigator.clipboard.writeText(email.text);
                      setMessage(
                        "Plain-text email copied. This browser could not copy bold formatting.",
                      );
                    } catch {
                      setMessage(
                        "Copy was unavailable. Open Preview email to select the summary, or use Email list.",
                      );
                    }
                  }
                }}
              >
                Copy formatted email
              </button>
              <button
                className="reference-action"
                type="button"
                disabled={!count || checking}
                onClick={download}
              >
                Download text
              </button>
            </div>
            <p>
              Print / PDF opens the print dialog. Email list opens a draft in
              your email app with plain text and blank lines. For larger text
              and bold store names, use Copy formatted email and paste into your
              draft.
            </p>
            {message ? <p role="status">{message}</p> : null}
            <details>
              <summary>Preview email</summary>
              <section
                aria-label="Email summary"
                className="shopping-email-preview"
                dangerouslySetInnerHTML={{ __html: email.html }}
              />
            </details>
            <details>
              <summary>Preview shopping list</summary>
              <textarea
                aria-label="Shopping list text"
                readOnly
                value={text}
                rows={8}
              />
            </details>
          </section>
        ) : null}
      </details>
      <section className="shopping-print" aria-label="Printable shopping list">
        <h1>Grocery shopping list</h1>
        {groups.map((group, index) => (
          <section key={index}>
            <h2>{group.name}</h2>
            <table>
              <thead>
                <tr>
                  <th>Done</th>
                  <th>Grocery</th>
                  <th>Quantity</th>
                  <th>Store</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row, i) => (
                  <tr key={i}>
                    <td>{row.checked ? "☑" : "☐"}</td>
                    <td>
                      <strong>{row.name}</strong>
                      {row.details?.length ? (
                        <ul className="shopping-product-details">
                          {row.details.map((detail, index) => (
                            <li key={index}>{detail}</li>
                          ))}
                        </ul>
                      ) : null}
                    </td>
                    <td>{row.quantity}</td>
                    <td>{row.store || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!group.rows.length ? <p>No items to get in this group.</p> : null}
          </section>
        ))}
        <p>{CHECKLIST_FOOTNOTE}</p>
      </section>
    </>
  );
}
