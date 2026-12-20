"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FlyerItem, ItemsResponse } from "@/lib/types";
import {
  appendProductDraft,
  normalizeProducts,
  productSearch,
  setProductSearch,
} from "@/lib/product-search";
import FlyerItemSearch from "./FlyerItemSearch";
import Icon from "./ui/Icon";

/** One search field accepts ordinary queries, comma-separated groceries and tags. */
export default function BrowseProductSearch({
  query,
  data,
  countStatus,
  onQuery,
  onSelect,
  onReviewFilters,
}: {
  query: string;
  data: ItemsResponse | null;
  countStatus: "ready" | "loading" | "unavailable";
  onQuery: (params: URLSearchParams) => void;
  onSelect: (item: FlyerItem) => void;
  onReviewFilters: () => void;
}) {
  const params = new URLSearchParams(query);
  const tagged = params.has("product");
  const q = params.get("q") ?? "";
  let terms: string[] = [],
    focus: string | null = null,
    urlError = "";
  try {
    ({ terms, focus } = productSearch(params));
  } catch (error) {
    urlError = (error as Error).message;
  }
  const [text, setText] = useState(tagged ? "" : q);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const lastTag = useRef<HTMLButtonElement>(null);
  const localQuery = useRef<{ q: string; tagged: boolean } | null>(null);
  const id = useId();
  useEffect(() => {
    const own = localQuery.current;
    if (own && own.q === q && own.tagged === tagged) {
      localQuery.current = null;
      return;
    }
    localQuery.current = null;
    setText(tagged ? "" : q);
    setError("");
    setReceipt("");
  }, [q, tagged]);
  function publish(next: URLSearchParams) {
    // Preserve characters typed while our own URL update is being rendered.
    localQuery.current = {
      q: next.get("q") ?? "",
      tagged: next.has("product"),
    };
    onQuery(next);
  }
  function create(draft: string) {
    try {
      if (normalizeProducts(draft.split(/[,\r\n]+/)).length)
        publish(appendProductDraft(window.location.search, draft));
      setText("");
      setError("");
      setReceipt("Grocery tags updated.");
      input.current?.focus();
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    }
  }
  function remove(term: string) {
    const current = productSearch(new URLSearchParams(window.location.search));
    const next = current.terms.filter((value) => value !== term);
    publish(setProductSearch(window.location.search, next, current.focus));
    setError("");
    setReceipt(`Removed ${term}.`);
    input.current?.focus();
  }
  const context = new URLSearchParams(query);
  if (tagged) context.set("group", "week");
  return (
    <section
      className="browse-search"
      id="grocery-search"
      aria-label="Product search"
    >
      {terms.length > 0 && (
        <>
          <ul className="grocery-tags" aria-label="Groceries to search">
            {terms.map((term, index) => {
              const count =
                countStatus === "ready"
                  ? data?.search?.terms.find((t) => t.value === term)?.count
                  : undefined;
              const label =
                count === undefined
                  ? countStatus === "unavailable"
                    ? "Count unavailable"
                    : "Searching…"
                  : count === 0
                    ? "No matches"
                    : `${count.toLocaleString()} ${count === 1 ? "offer" : "offers"}`;
              return (
                <li
                  key={term}
                  className="grocery-tag"
                  data-active={focus === term}
                >
                  <button
                    type="button"
                    aria-label={`Show offers for ${term}`}
                    aria-describedby={`${id}-count-${index}`}
                    aria-pressed={focus === term}
                    onClick={() =>
                      publish(
                        setProductSearch(
                          window.location.search,
                          terms,
                          focus === term ? null : term,
                        ),
                      )
                    }
                  >
                    <strong>{term}</strong>
                    <span id={`${id}-count-${index}`}>{label}</span>
                  </button>
                  <button
                    type="button"
                    ref={index === terms.length - 1 ? lastTag : undefined}
                    aria-label={`Remove ${term}`}
                    onClick={() => remove(term)}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="grocery-search__summary">
            <p>
              {focus
                ? `Showing offers for ${focus}.`
                : `Showing offers for any grocery on your list (${terms.length}).`}
            </p>
            <button
              type="button"
              className="link-btn"
              aria-pressed={!focus}
              onClick={() =>
                publish(setProductSearch(window.location.search, terms))
              }
            >
              All groceries
            </button>
          </div>
        </>
      )}
      <div className="browse-product-filter">
        <FlyerItemSearch
          label="Filter flyer products"
          showLabel
          placeholder={
            terms.length ? "Add another product…" : "Products, e.g. milk, eggs"
          }
          value={text}
          inputRef={input}
          context={context.toString()}
          onChange={(value) => {
            setText(value);
            if (!/[,\r\n]/.test(value)) setError("");
          }}
          onCreateTag={create}
          onEmptyBackspace={() => lastTag.current?.focus()}
          submitHint="Separate products with commas, or choose Create tag. Select an offer to view it."
          onSubmit={(value) => {
            try {
              const next = new URLSearchParams(window.location.search);
              if (productSearch(next).terms.length || /[,\r\n]/.test(value)) {
                if (value) create(value);
                return;
              }
              const normalized = normalizeProducts([value])[0] ?? "";
              next.delete("product");
              next.delete("product_focus");
              next.delete("offset");
              next.delete("limit");
              if (normalized) next.set("q", normalized);
              else next.delete("q");
              if (!next.size) next.set("q", "");
              setText(normalized);
              publish(next);
              setError("");
            } catch (error) {
              setError((error as Error).message);
            }
          }}
          onSelect={onSelect}
        />
        {(q || terms.length > 0 || urlError) && (
          <button
            type="button"
            className="link-btn"
            aria-label="Clear product filter"
            onClick={() => {
              const next = new URLSearchParams(window.location.search);
              for (const key of [
                "q",
                "product",
                "product_focus",
                "offset",
                "limit",
              ])
                next.delete(key);
              if (!next.size) next.set("q", "");
              setText("");
              setError("");
              setReceipt("Product search cleared.");
              publish(next);
            }}
          >
            Clear
          </button>
        )}
      </div>
      <p className="grocery-search__hint">
        Use commas to search several products, or hover over the field and
        choose Create tag.
      </p>
      {terms.length > 0 && (
        <p className="grocery-search__hint">
          No matches means no matching offers in the selected flyers.{" "}
          <button type="button" className="link-btn" onClick={onReviewFilters}>
            Review filters
          </button>
        </p>
      )}
      {(error || urlError) && (
        <p role="alert" className="grocery-search__error">
          {error || urlError}
        </p>
      )}
      <p className="sr-only" role="status">
        {receipt}
      </p>
    </section>
  );
}
