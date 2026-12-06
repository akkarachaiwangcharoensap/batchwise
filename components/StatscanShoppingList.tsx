"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  readUserValue,
  writeUserValue,
  subscribeUserData,
  userDataStatus,
  serverUserDataStatus,
} from "@/lib/user-data/client";
import {
  STATSCAN_LIST_KEY,
  STATSCAN_LIST_LIMIT,
  parseStatscanSelection,
} from "@/lib/statscan-selection";
import {
  STATSCAN_LIST_TITLE,
  STATSCAN_LIST_CAVEAT,
  STATSCAN_LIST_SOURCE,
  STATSCAN_TABLE_URL,
  STATSCAN_LICENCE_URL,
  statscanReferenceRows,
  statscanListScope,
  statscanPriceSummary,
  statscanListText,
  statscanListMailto,
} from "@/lib/statscan-list";
import type {
  StatscanProduct,
  StatscanReferenceList,
} from "@/lib/statscan-types";
import { referenceMonth } from "@/lib/reference-geography";
import Button, { IconButton } from "./ui/Button";
import Icon from "./ui/Icon";
import CategoryIllustration from "./CategoryIllustration";

export function useStatscanSelection() {
  const raw = useSyncExternalStore(
    subscribeUserData,
    () => readUserValue(STATSCAN_LIST_KEY),
    () => null,
  );
  const status = useSyncExternalStore(
    subscribeUserData,
    userDataStatus,
    serverUserDataStatus,
  );
  const selection = useMemo(() => {
    try {
      return { ids: parseStatscanSelection(raw), error: "" };
    } catch {
      return {
        ids: [] as string[],
        error:
          "Your saved reference selection could not be read. Export your personal data before repairing it.",
      };
    }
  }, [raw]);
  const [message, setMessage] = useState("");
  const editable = status.ready && !status.conflict && !selection.error;
  function toggle(id: string) {
    const ids = selection.ids.includes(id)
      ? selection.ids.filter((value) => value !== id)
      : [...selection.ids, id];
    if (ids.length > STATSCAN_LIST_LIMIT) {
      setMessage(
        "You can select up to 100 products. Remove a reference to add another.",
      );
      return;
    }
    if (!writeUserValue(STATSCAN_LIST_KEY, JSON.stringify(ids))) {
      setMessage(
        "Your profile is unavailable or has conflicting changes. Use the save recovery controls and try again.",
      );
      return;
    }
    setMessage("");
  }
  return { ...selection, editable, message, toggle };
}

function download(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function StatscanShoppingList({
  ids,
  geography,
  month,
  generation,
  productLabels,
  catalogProducts,
  revision,
  onRemove,
  onReload,
  editable,
}: {
  ids: string[];
  geography: string | undefined;
  month: string | null;
  generation: string | undefined;
  productLabels: Record<string, string> | undefined;
  catalogProducts: StatscanProduct[] | undefined;
  revision: number;
  onRemove: (id: string) => void;
  onReload: () => void;
  editable: boolean;
}) {
  const [result, setResult] = useState<{
    key: string;
    data: StatscanReferenceList;
  } | null>(null);
  const [failure, setFailure] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const products = ids.join(",");
  const key = JSON.stringify([
    products,
    geography,
    month,
    generation,
    revision,
  ]);
  const list = result?.key === key ? result.data : null;
  const error = failure?.key === key ? failure.message : "";
  const pendingRows = list
    ? []
    : ids.flatMap((id) => {
        const label =
          productLabels?.[id] ??
          catalogProducts?.find((product) => product.product_id === id)
            ?.original_label ??
          result?.data.entries.find((entry) => entry.product_id === id)?.product
            ?.original_label;
        return label ? [{ id, label }] : [];
      });
  const unresolved = ids.length - pendingRows.length;
  useEffect(() => {
    if (!products || !geography || !generation) return;
    const ac = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams({ products, geography: geography! });
        if (month) params.set("month", month);
        const response = await fetch(`/api/statscan/list?${params}`, {
          cache: "no-store",
          signal: AbortSignal.any([ac.signal, AbortSignal.timeout(15000)]),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "References could not be loaded.");
        if (
          data.source.generation !== generation ||
          (data.month ?? null) !== month
        )
          throw new Error(
            "The source changed while loading. Retry to load current prices.",
          );
        if (!ac.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!ac.signal.aborted)
          setFailure({
            key,
            message:
              error instanceof Error
                ? error.message
                : "References could not be loaded.",
          });
      }
    }
    void load();
    return () => ac.abort();
  }, [products, geography, month, generation, key]);
  const rows = list ? statscanReferenceRows(list) : [];
  const text = list ? statscanListText(list) : "";
  const mailto = statscanListMailto(text);
  return (
    <>
      <section
        className="statscan-shopping"
        id="shopping-references"
        aria-labelledby="shopping-references-title"
      >
        <div className="statscan-shopping-heading">
          <span className="statscan-shopping-icon">
            <Icon name="bookmark" size="lg" />
          </span>
          <div>
            <h2 id="shopping-references-title">Your shopping references</h2>
            <p role="status">
              {ids.length} product{ids.length === 1 ? "" : "s"} selected
              {list && ` · ${statscanListScope(list)}`}
            </p>
          </div>
        </div>
        {!ids.length ? (
          <p className="statscan-empty">
            Check products to add them to this list.
          </p>
        ) : !list ? (
          <div>
            {error ? (
              <p role="alert">Your selection is saved. {error}</p>
            ) : (
              <p role="status">
                {geography && generation
                  ? "Loading selected reference prices…"
                  : "Waiting for the product catalogue and geography…"}
              </p>
            )}
            {error && (
              <Button type="button" onClick={onReload}>
                Retry shopping references
              </Button>
            )}
            {pendingRows.length > 0 && (
              <ul className="statscan-reference-rows">
                {pendingRows.map(({ id, label }) => (
                  <li key={id} className="statscan-reference-heading">
                    <span>{label}</span>
                    <IconButton
                      icon="close"
                      disabled={!editable}
                      label={`Remove ${label} from shopping references`}
                      onClick={() => onRemove(id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {unresolved > 0 && (
              <p className="fineprint">
                {unresolved} selected{" "}
                {unresolved === 1 ? "product name is" : "product names are"}{" "}
                unavailable while references load.
              </p>
            )}
          </div>
        ) : (
          <>
            <div
              className="reference-actions statscan-shopping-actions"
              role="group"
              aria-label="Export shopping references"
            >
              <Button
                type="button"
                variant="primary"
                icon="download"
                onClick={() =>
                  download(
                    text,
                    "text/plain;charset=utf-8",
                    "statscan-shopping-references.txt",
                  )
                }
              >
                Download text
              </Button>
              <Button type="button" onClick={() => window.print()}>
                Print / PDF
              </Button>
              <a className="btn" href={mailto}>
                Email list
              </a>
              <Button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setMessage("List copied.");
                  } catch {
                    setMessage(
                      "Copy is unavailable. Download the list or select the complete text in the preview below.",
                    );
                  }
                }}
              >
                Copy list
              </Button>
            </div>
            {message && <p role="status">{message}</p>}
            <ul className="statscan-reference-rows">
              {rows.map((row) => (
                <li key={row.id}>
                  <div className="statscan-reference-heading">
                    <CategoryIllustration category={row.category} />
                    <h3>{row.name}</h3>
                    <IconButton
                      icon="close"
                      disabled={!editable}
                      label={`Remove ${row.name} from shopping references`}
                      onClick={() => onRemove(row.id)}
                    />
                  </div>
                  {row.published ? (
                    <>
                      <div className="statscan-row-price">
                        <strong>{row.published}</strong>
                        {!list.month && (
                          <span>{referenceMonth(row.month)}</span>
                        )}
                      </div>
                      {row.converted && (
                        <p className="statscan-row-converted">
                          {row.converted} <span>calculated</span>
                        </p>
                      )}
                      {(row.older || row.flags) && (
                        <div className="statscan-row-flags">
                          {row.older && (
                            <span>
                              <Icon name="calendar" size="sm" /> Older reference
                            </span>
                          )}
                          {row.flags && (
                            <span>
                              <Icon name="info" size="sm" /> Source flag{" "}
                              {row.flags}
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="statscan-row-unavailable">
                      <Icon name="info" size="sm" /> Reference price unavailable
                      {row.flags && ` · ${row.flags}`}
                    </p>
                  )}
                  {row.note && (
                    <details className="statscan-row-details">
                      <summary>Product note</summary>
                      <p>{row.note}</p>
                    </details>
                  )}
                </li>
              ))}
            </ul>
            <details className="quiet-details statscan-list-source">
              <summary>Source details</summary>
              <p>
                Statistics Canada monthly retail averages.{" "}
                {STATSCAN_LIST_CAVEAT}
              </p>
              <p className="trends-source-links">
                <a href={STATSCAN_TABLE_URL}>Source table</a>
                <a href={STATSCAN_LICENCE_URL}>Open Licence</a>
              </p>
            </details>
            <details className="quiet-details">
              <summary>Preview list</summary>
              <textarea
                aria-label="Shopping reference list text"
                readOnly
                value={text}
                rows={Math.min(10, rows.length + 7)}
              />
            </details>
          </>
        )}
      </section>
      {list && ids.length > 0 && (
        <section
          className="statscan-print"
          aria-label="Printable Statistics Canada references"
        >
          <h1>{STATSCAN_LIST_TITLE}</h1>
          <p>{statscanListScope(list)}</p>
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Reference</th>
                <th>Store price / notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>☐ {row.name}</td>
                  <td>{statscanPriceSummary(row, list.month)}</td>
                  <td></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{STATSCAN_LIST_CAVEAT}</p>
          <p>{STATSCAN_LIST_SOURCE}</p>
          <p>Source table 18-10-0245-01: {STATSCAN_TABLE_URL}</p>
          <p>Statistics Canada Open Licence: {STATSCAN_LICENCE_URL}</p>
        </section>
      )}
    </>
  );
}
