"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FlyerItem } from "@/lib/types";
import {
  PLAN_UNITS,
  snapshot,
  type ListEntry,
  type ShoppingList,
} from "@/lib/planner";
import {
  choiceKey,
  loadChoice,
  type PersonalChoice,
} from "@/lib/benchmark-display";
import { sameProduct } from "@/lib/watchlist";
import { watchPricing } from "@/lib/watchlist-pricing";
import { money, thumbSrc, formatShortDay } from "@/lib/format";
import { categoryLabel } from "@/lib/categories";
import { FROM_LIST_FLAG } from "./BackLink";
import Thumb from "./Thumb";
import PriceTag from "./PriceTag";
import InfoTip from "./InfoTip";

export default function WatchlistItem({
  entry,
  item,
  current,
  status,
  verified,
  groups,
  groupId,
  candidates,
  truncated,
  onEdit,
  onMove,
  onRemove,
  itemHref,
}: {
  entry: ListEntry;
  item: FlyerItem | null;
  current: boolean;
  status: string;
  verified: boolean;
  groups: ShoppingList[];
  groupId: string;
  candidates: FlyerItem[];
  truncated: boolean;
  onEdit: (patch: Partial<ListEntry>) => void;
  onMove: (id: string) => void;
  onRemove: () => void;
  itemHref: (id: number) => string;
}) {
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<PersonalChoice | null>(null);
  const [validation, setValidation] = useState("");
  const key = item ? choiceKey(item) : "";
  useEffect(() => {
    const update = () => setChoice(key ? loadChoice(key) : null);
    update();
    window.addEventListener("flyer:benchmark-choice", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("flyer:benchmark-choice", update);
      window.removeEventListener("storage", update);
    };
  }, [key]);
  const pricing = item ? watchPricing(item, entry, choice) : null;
  const difference =
    item?.price != null &&
    entry.deal?.price != null &&
    sameProduct(item, entry.deal)
      ? item.price - entry.deal.price
      : null;
  const name =
    entry.name === entry.deal?.name ? item?.name || entry.name : entry.name;
  function rememberReturn() {
    try {
      sessionStorage.setItem(FROM_LIST_FLAG, "1");
    } catch {
      /* ordinary browser back still works */
    }
  }
  return (
    <li className={`watch-row ${entry.checked ? "is-complete" : ""}`}>
      <label className="watch-check">
        <input
          type="checkbox"
          checked={entry.checked}
          aria-label={`Mark ${name} as ${entry.checked ? "needed" : "purchased"}`}
          onChange={(e) => onEdit({ checked: e.target.checked })}
        />
      </label>
      {item && (
        <div className="watch-thumb">
          <Thumb src={thumbSrc(item)} name={name} category={item.category} />
        </div>
      )}
      <div className="watch-item-main">
        <div className="watch-item-heading">
          <div>
            <h3>
              {item ? (
                <Link href={itemHref(item.item_id)} onClick={rememberReturn}>
                  {name}
                </Link>
              ) : (
                name
              )}
            </h3>
            <p className="watch-help">
              {item?.merchant}
              {item?.valid_to ? ` · Ends ${formatShortDay(item.valid_to)}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="watch-remove"
            aria-label={`Remove ${name}`}
            title="Remove item; Undo is available"
            onClick={onRemove}
          >
            ×
          </button>
        </div>
        <p className={`watch-status ${verified && current ? "is-active" : ""}`}>
          {entry.checked ? "Completed · " : ""}
          {status}
        </p>
        {item && (
          <div className="watch-price-line">
            <PriceTag item={item} />
            {pricing?.per && (
              <span>
                {pricing.per}{" "}
                <small>
                  (calculated{pricing.personal ? ", your price details" : ""}
                  {pricing.assumed ? ", assumed" : ""})
                </small>
              </span>
            )}
            {item.category_basis === "manual" && (
              <span className="tag">
                {categoryLabel(item.category)} (manual)
              </span>
            )}
          </div>
        )}
        {difference != null && difference !== 0 && (
          <p className="watch-help">
            {money(Math.abs(difference))} {difference < 0 ? "lower" : "higher"}{" "}
            than your saved offer · same stated size and terms
          </p>
        )}
        <div className="watch-item-controls">
          <label className="watch-quantity-label">
            Quantity
            <input
              key={`${entry.id}:${entry.amount}`}
              type="number"
              aria-label={`Quantity for ${name}`}
              min="0.01"
              max="10000"
              step="any"
              defaultValue={entry.amount}
              onBlur={(e) => {
                const amount = Number(e.target.value);
                if (Number.isFinite(amount) && amount > 0 && amount <= 10000) {
                  onEdit({ amount });
                  setValidation("");
                } else {
                  e.target.value = String(entry.amount);
                  setValidation("Enter a quantity between 0 and 10,000.");
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
          <label>
            <span className="sr-only">Quantity unit for {name}</span>
            <select
              aria-label={`Quantity unit for ${name}`}
              value={entry.unit}
              onChange={(e) =>
                onEdit({ unit: e.target.value as ListEntry["unit"] })
              }
            >
              {Object.entries(PLAN_UNITS).map(([value, label]) => (
                <option key={value} value={value}>
                  {value === "offer" ? "Flyer offers / packages" : label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Group for {name}</span>
            <select
              aria-label={`Group for ${name}`}
              value={groupId}
              onChange={(e) => onMove(e.target.value)}
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {validation && (
          <p className="watch-help" role="alert">
            {validation}
          </p>
        )}
        {pricing && (
          <div className="watch-cost">
            <div>
              <span>
                {verified && current
                  ? "Estimated cost"
                  : "Saved-price estimate"}
              </span>
              <strong>
                {pricing.total == null
                  ? "Check quantity"
                  : money(pricing.total)}
              </strong>
            </div>
            <InfoTip label={`About the estimate for ${name}`}>
              Uses your quantity and the displayed flyer price, including saved
              price-detail corrections. Package quantities round up to whole
              offers. Taxes and deposits are excluded. An expired or unverified
              price is only a saved-price estimate.
            </InfoTip>
          </div>
        )}
        <div className="watch-row-actions">
          <button
            className="link-btn"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Close editor" : "Edit item"}
          </button>
          {pricing && (
            <details className="watch-breakdown">
              <summary>Price breakdown</summary>
              <div>
                <p>
                  {pricing.basis}
                  {pricing.personal ? " · saved on this device" : ""}
                </p>
                {pricing.normalization && (
                  <p>{pricing.normalization} (calculated)</p>
                )}
                <p>{pricing.calculation}</p>
                {entry.unit !== "offer" && (
                  <p>
                    Requested: {entry.amount} {entry.unit}.{" "}
                    {pricing.personal && choice?.pricingMode === "rate"
                      ? "Charged by quantity."
                      : "Whole packages are rounded up where required."}
                  </p>
                )}
                {pricing.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
                <Link href={itemHref(item!.item_id)} onClick={rememberReturn}>
                  Edit flyer price details →
                </Link>
              </div>
            </details>
          )}
        </div>
        {editing && (
          <form
            className="watch-inline-editor"
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget)
                .get("name")
                ?.toString()
                .trim();
              if (value) {
                onEdit({
                  name: value,
                  ...(!entry.deal ? { query: value.slice(0, 100) } : {}),
                });
                setEditing(false);
              }
            }}
          >
            <label>
              Item name
              <input
                name="name"
                defaultValue={name}
                required
                maxLength={1000}
              />
            </label>
            <button className="btn" type="submit">
              Save name
            </button>
            {pricing && (
              <p className="watch-help">
                {pricing.basis} · {pricing.calculation}. Use “Edit flyer price
                details” in Price breakdown to correct the offer’s size or rate.
              </p>
            )}
          </form>
        )}
        <details className="watch-alternatives">
          <summary>
            {item ? "Compare other offers" : "Find a flyer offer"}
          </summary>
          <p className="watch-help">
            Choose a replacement only after checking the brand, size and
            conditions. Your saved quantity and checkmark stay in place.
          </p>
          {!verified ? (
            <p className="watch-help">Check prices to load current offers.</p>
          ) : !candidates.length ? (
            <p className="watch-help">
              No current offers found.{" "}
              <Link href={`/?q=${encodeURIComponent(entry.name)}`}>
                Browse for this item →
              </Link>
            </p>
          ) : (
            candidates.slice(0, 8).map((candidate) => (
              <div className="watch-alternative" key={candidate.item_id}>
                <span>
                  <Link
                    href={itemHref(candidate.item_id)}
                    onClick={rememberReturn}
                  >
                    {candidate.name}
                  </Link>
                  <small>
                    {candidate.merchant} ·{" "}
                    {candidate.price == null
                      ? "Price unavailable"
                      : money(candidate.price)}{" "}
                    · {candidate.post_price_text}
                  </small>
                </span>
                <button
                  className="btn"
                  onClick={() => onEdit({ deal: snapshot(candidate) })}
                >
                  Use this deal
                </button>
              </div>
            ))
          )}
          {truncated && (
            <p className="watch-help">
              Showing the first offers. Browse flyers for more options.
            </p>
          )}
        </details>
      </div>
    </li>
  );
}
