"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { usePlanner } from "@/lib/planner-store";
import { money, thumbSrc } from "@/lib/format";
import { PLAN_UNITS } from "@/lib/planner";
import CartIcon from "./CartIcon";
import Thumb from "./Thumb";
import Icon from "./ui/Icon";

const PREVIEW_LIMIT = 5;

export default function WatchlistPreview({
  active = false,
}: {
  active?: boolean;
}) {
  const { state, error } = usePlanner();
  const entries = state.lists.flatMap((group) =>
    group.entries.map((entry) => ({ entry, group })),
  );
  const count = entries.length;
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLAnchorElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();

  function cancelTimer() {
    clearTimeout(timer.current);
  }
  function close() {
    cancelTimer();
    setOpen(false);
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !container.current?.contains(event.target)
      ) {
        clearTimeout(timer.current);
        setOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      clearTimeout(timer.current);
      setOpen(false);
      if (container.current?.contains(document.activeElement)) {
        trigger.current?.focus();
        event.preventDefault();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div
      ref={container}
      className="watchlist-preview"
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        cancelTimer();
        timer.current = setTimeout(() => setOpen(true), 160);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch") return;
        cancelTimer();
        if (!event.currentTarget.contains(document.activeElement))
          timer.current = setTimeout(() => setOpen(false), 180);
      }}
      onFocus={(event) => {
        cancelTimer();
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <Link
        ref={trigger}
        href="/plan"
        className="planner-link"
        aria-current={active ? "page" : undefined}
        aria-label={`Deal watchlist${count ? `, ${count} items` : ""}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={close}
      >
        <CartIcon />
        <span className="cart-link-label">
          <span className="cart-link-label__full">Watchlist</span>
          <span className="cart-link-label__short">List</span>
        </span>
        {count > 0 ? <span className="badge">{count}</span> : null}
      </Link>
      <section
        id={id}
        className="watchlist-preview__panel"
        aria-labelledby={`${id}-title`}
        hidden={!open}
      >
        <div className="watchlist-preview__heading">
          <h2 id={`${id}-title`}>Your watchlist</h2>
          {!error && (
            <span>
              {count} {count === 1 ? "item" : "items"}
            </span>
          )}
        </div>
        {error ? (
          <p className="watchlist-preview__empty" role="status">
            {error}
          </p>
        ) : count ? (
          <>
            <ul
              className="watchlist-preview__items"
              aria-label="Saved watchlist items"
            >
              {entries.slice(0, PREVIEW_LIMIT).map(({ entry, group }) => (
                <li
                  key={`${group.id}:${entry.id}`}
                  className={entry.checked ? "is-complete" : undefined}
                >
                  <div className="watchlist-preview__thumb">
                    <Thumb
                      src={entry.deal ? thumbSrc(entry.deal) : null}
                      category={entry.deal?.category ?? "other"}
                      name={entry.name}
                    />
                  </div>
                  <div className="watchlist-preview__item">
                    <strong>{entry.name}</strong>
                    <span>
                      {[entry.deal?.merchant, group.name]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <span>
                      Qty {entry.amount}{" "}
                      {entry.unit === "offer"
                        ? entry.amount === 1
                          ? "offer"
                          : "offers"
                        : PLAN_UNITS[entry.unit]}
                      {entry.checked && (
                        <>
                          {" "}
                          · <Icon name="check" size="sm" /> Purchased
                        </>
                      )}
                    </span>
                  </div>
                  {entry.deal && (
                    <span className="watchlist-preview__price">
                      {entry.deal.price == null
                        ? "No price"
                        : money(entry.deal.price)}
                      <small>saved offer</small>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="watchlist-preview__note">
              {count > PREVIEW_LIMIT && (
                <p>+{count - PREVIEW_LIMIT} more in your watchlist</p>
              )}
              {entries
                .slice(0, PREVIEW_LIMIT)
                .some(({ entry }) => entry.deal) && (
                <p>
                  Saved prices may have changed. Check current offers in your
                  watchlist.
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="watchlist-preview__empty">
            <Icon name="bookmark" size="lg" />
            <strong>Your watchlist is empty</strong>
            <p>
              Save flyer offers with the bookmark, or add groceries to your
              list.
            </p>
          </div>
        )}
        <div className="watchlist-preview__footer">
          <Link href="/plan" className="btn btn--primary" onClick={close}>
            View full watchlist <Icon name="chevronRight" size="sm" />
          </Link>
        </div>
      </section>
    </div>
  );
}
