"use client";

import Icon from "./ui/Icon";
import Button from "./ui/Button";
import { useEffect, useId, useRef, useState } from "react";
import type { FlyerItem } from "@/lib/types";
import { itemName, money, thumbSrc } from "@/lib/format";
import { choiceKey, loadChoice } from "@/lib/benchmark-display";
import { watchPricing } from "@/lib/watchlist-pricing";
import { useFlyerResults } from "./useFlyerResults";
import LocalDate from "./LocalDate";
import Thumb from "./Thumb";

/** Shared suggestions; selecting an offer and submitting a text search are separate actions. */
export default function FlyerItemSearch({
  label,
  placeholder,
  value,
  onChange,
  onSelect,
  onSubmit,
  context = "",
  buttonLabel = "Search",
  savedIds = [],
  className = "",
  inputRef,
  showLabel = false,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSelect: (item: FlyerItem) => void;
  onSubmit: (value: string) => void;
  context?: string;
  buttonLabel?: string;
  savedIds?: number[];
  className?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  showLabel?: boolean;
}) {
  const id = useId(),
    listId = `flyer-suggestions-${id}`,
    helpId = `flyer-search-help-${id}`;
  const ownInput = useRef<HTMLInputElement>(null),
    input = inputRef ?? ownInput;
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [active, setActive] = useState(-1);
  const [, setChoiceRevision] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => setActive(-1), [value, context]);
  useEffect(() => {
    const refresh = () => setChoiceRevision((v) => v + 1);
    window.addEventListener("flyer:benchmark-choice", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("flyer:benchmark-choice", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const params = new URLSearchParams(context);
  params.set("q", query);
  params.delete("offset");
  params.delete("limit");
  const showing = open && !!value.trim(),
    enabled = showing && query === value.trim();
  const { data, loading, error, refreshFailed, matchesQuery, retry } =
    useFlyerResults(params.toString(), 8, !enabled, enabled ? 300000 : 0);
  const failed = enabled && (error || refreshFailed);
  const waiting =
    showing && (!enabled || loading || (!matchesQuery && !failed));
  const items = enabled && matchesQuery && !failed ? (data?.items ?? []) : [];
  const activeId =
    showing && active >= 0 && items[active]
      ? `${listId}-${items[active].item_id}`
      : undefined;
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  function select(item: FlyerItem) {
    setOpen(false);
    setActive(-1);
    onSelect(item);
    input.current?.focus();
  }
  function submit() {
    setOpen(false);
    setActive(-1);
    onSubmit(value.trim());
  }
  return (
    <form
      role="search"
      aria-label={label}
      className={`flyer-item-search ${className}`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div className="flyer-item-search__field">
        {showLabel && (
          <label
            className="flyer-item-search__label"
            htmlFor={`flyer-search-${id}`}
          >
            {label}
          </label>
        )}
        <label className="nav__search">
          {!showLabel && <span className="sr-only">{label}</span>}
          <Icon name="search" />
          <input
            ref={input}
            id={`flyer-search-${id}`}
            role="combobox"
            type="search"
            aria-autocomplete="list"
            aria-expanded={showing}
            aria-controls={showing ? listId : undefined}
            aria-activedescendant={activeId}
            aria-describedby={showing ? helpId : undefined}
            autoComplete="off"
            maxLength={100}
            placeholder={placeholder}
            value={value}
            onClick={() => setOpen(true)}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              onChange(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
                setActive(-1);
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
              if (event.key === "Enter" && active >= 0 && items[active]) {
                event.preventDefault();
                select(items[active]);
              }
            }}
          />
        </label>
        {showing && (
          <div className="flyer-suggestions">
            <p id={helpId} className="flyer-suggestions__help">
              {buttonLabel === "Search"
                ? "Select an offer to view it, or press Enter to search."
                : "Select a flyer offer, or use Add item to save a grocery without an offer."}
            </p>
            {failed ? (
              <p role="alert" className="flyer-suggestions__message">
                {error?.error ?? "Couldn’t refresh offers."}{" "}
                <button type="button" className="link-btn" onClick={retry}>
                  Retry offers
                </button>
              </p>
            ) : waiting ? (
              <p role="status" className="flyer-suggestions__message">
                Searching flyers…
              </p>
            ) : !items.length ? (
              <p role="status" className="flyer-suggestions__message">
                {params.get("period") === "past"
                  ? "No previous flyer items found."
                  : "No current flyer items found."}
              </p>
            ) : null}
            <ul
              id={listId}
              role="listbox"
              aria-label={`${label} suggestions`}
              aria-busy={waiting}
            >
              {items.map((item, index) => {
                const pricing = watchPricing(
                  item,
                  { amount: 1, unit: "offer" },
                  loadChoice(choiceKey(item)),
                );
                const src = thumbSrc(item),
                  saved = savedIds.includes(item.item_id);
                return (
                  <li
                    key={item.item_id}
                    id={`${listId}-${item.item_id}`}
                    role="option"
                    aria-selected={active === index}
                    className="flyer-suggestions__option"
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => select(item)}
                    onPointerMove={() => setActive(index)}
                  >
                    <span className="flyer-suggestions__thumb">
                      <Thumb
                        key={src ?? "none"}
                        src={src}
                        name={itemName(item)}
                        category={item.category}
                      />
                    </span>
                    <span className="flyer-suggestions__item">
                      <strong>{itemName(item)}</strong>
                      <span>
                        {[item.merchant, item.brand, item.post_price_text]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {pricing.per && (
                        <small>
                          {pricing.per} (calculated
                          {pricing.personal ? ", your price details" : ""})
                        </small>
                      )}
                      {params.get("period") === "past" ? (
                        <small>
                          Past price · Ended{" "}
                          <LocalDate iso={item.valid_to} year />
                        </small>
                      ) : null}
                      {item.price_basis === "manual" && (
                        <small>Edited price</small>
                      )}
                      {saved && <small>Already in this group</small>}
                    </span>
                    <span className="flyer-suggestions__price">
                      {item.price == null
                        ? "Price unavailable"
                        : money(item.price)}
                    </span>
                  </li>
                );
              })}
            </ul>
            {!waiting && !failed && (data?.total ?? 0) > items.length && (
              <p className="flyer-suggestions__help">
                Showing the first {items.length} of {data!.total} offers. Add a
                store, brand or size to narrow your search.
              </p>
            )}
          </div>
        )}
      </div>
      <Button
        type="submit"
        className="flyer-item-search__submit"
        disabled={buttonLabel !== "Search" && !value.trim()}
      >
        <span>{buttonLabel}</span>
        <Icon name="search" className="flyer-item-search__submit-icon" />
      </Button>
    </form>
  );
}
