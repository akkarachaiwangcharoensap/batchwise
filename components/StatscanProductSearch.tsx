"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { categoryLabel } from "@/lib/categories";
import type { StatscanCatalog, StatscanProduct } from "@/lib/statscan-types";
import Button from "./ui/Button";
import Icon from "./ui/Icon";
import CategoryIllustration from "./CategoryIllustration";

/** Source-product lookup; selecting a series and submitting a search are separate actions. */
export default function StatscanProductSearch({
  value,
  category,
  revision,
  onSubmit,
  onSelect,
  children,
}: {
  value: string;
  category: string;
  revision: number;
  onSubmit: (query: string) => void;
  onSelect: (product: StatscanProduct) => void;
  children?: ReactNode;
}) {
  const id = useId();
  const listId = `statscan-suggestions-${id}`;
  const helpId = `statscan-search-help-${id}`;
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data?: StatscanCatalog;
    error?: string;
  } | null>(null);
  useEffect(() => setText(value), [value]);
  useEffect(() => setActive(-1), [text, category, revision]);

  const query = text.trim();
  const showing = open && !!query;
  const key = JSON.stringify([query, category, revision, retry]);
  useEffect(() => {
    if (!showing) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: query, limit: "8", offset: "0" });
      if (category) params.set("category", category);
      try {
        const response = await fetch(`/api/statscan/products?${params}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            data.error || "Statistics Canada products could not be loaded.",
          );
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({
            key,
            error:
              error instanceof Error
                ? error.message
                : "Statistics Canada products could not be loaded.",
          });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showing, query, category, key]);

  const current = result?.key === key ? result : null;
  const waiting = showing && !current;
  const items = current?.data?.products ?? [];
  const activeId =
    showing && active >= 0 && items[active]
      ? `${listId}-${items[active].product_id}`
      : undefined;
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  function dismiss() {
    setOpen(false);
    setActive(-1);
  }
  function select(product: StatscanProduct) {
    input.current?.focus();
    dismiss();
    onSelect(product);
  }
  return (
    <form
      role="search"
      aria-label="Search Statistics Canada"
      onSubmit={(event) => {
        event.preventDefault();
        dismiss();
        onSubmit(query);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) dismiss();
      }}
    >
      <div className="flyer-item-search trends-search-row">
        <div className="flyer-item-search__field">
          <label className="nav__search">
            <span className="sr-only">Search Statistics Canada products</span>
            <Icon name="search" />
            <input
              ref={input}
              role="combobox"
              type="search"
              name="q"
              aria-autocomplete="list"
              aria-expanded={showing}
              aria-controls={showing ? listId : undefined}
              aria-activedescendant={activeId}
              aria-describedby={showing ? helpId : undefined}
              autoComplete="off"
              maxLength={100}
              placeholder="Search products"
              value={text}
              onClick={() => setOpen(true)}
              onFocus={() => setOpen(true)}
              onChange={(event) => {
                setText(event.target.value);
                setOpen(true);
                setActive(-1);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape") {
                  event.preventDefault();
                  dismiss();
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setOpen(true);
                  if (items.length)
                    setActive((index) =>
                      event.key === "ArrowDown"
                        ? Math.min(index + 1, items.length - 1)
                        : index < 0
                          ? items.length - 1
                          : Math.max(index - 1, 0),
                    );
                }
                if (
                  event.key === "Enter" &&
                  showing &&
                  active >= 0 &&
                  items[active]
                ) {
                  event.preventDefault();
                  select(items[active]);
                }
              }}
            />
          </label>
          {showing && (
            <div className="flyer-suggestions">
              <p id={helpId} className="flyer-suggestions__help">
                Select a Statistics Canada product to view its price history, or
                press Enter to search.
              </p>
              {current?.error ? (
                <p role="alert" className="flyer-suggestions__message">
                  {current.error}{" "}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setRetry((n) => n + 1)}
                  >
                    Retry products
                  </button>
                </p>
              ) : waiting ? (
                <p role="status" className="flyer-suggestions__message">
                  Searching Statistics Canada products…
                </p>
              ) : !items.length ? (
                <p role="status" className="flyer-suggestions__message">
                  No Statistics Canada products found.
                </p>
              ) : null}
              <ul
                id={listId}
                role="listbox"
                aria-label="Statistics Canada product suggestions"
                aria-busy={waiting}
              >
                {items.map((product, index) => (
                  <li
                    key={product.product_id}
                    id={`${listId}-${product.product_id}`}
                    role="option"
                    aria-selected={active === index}
                    className="flyer-suggestions__option"
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => setActive(index)}
                    onClick={() => select(product)}
                  >
                    <span className="flyer-suggestions__thumb">
                      <CategoryIllustration
                        category={product.category}
                        className="thumb__illustration"
                      />
                    </span>
                    <span className="flyer-suggestions__item">
                      <strong>{product.original_label}</strong>
                      <small>
                        {categoryLabel(product.category)} · Statistics Canada
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
              {current?.data && current.data.total > items.length && (
                <p className="flyer-suggestions__help">
                  Showing the first {items.length} of {current.data.total}{" "}
                  products. Add a size or choose a category to narrow your
                  search.
                </p>
              )}
            </div>
          )}
        </div>
        <Button type="submit" variant="primary">
          Search
        </Button>
      </div>
      {children}
    </form>
  );
}
