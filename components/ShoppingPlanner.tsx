"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import {
  cartBenchmark,
  cartOfferStatus,
  cartIds,
  cartRows,
  cartQuantityBasis,
  removeCartItem,
  removedEntries,
  restoreCartItem,
  setCartAmount,
  type RemovedEntry,
} from "@/lib/cart";
import { dateOnly, quote, today, validAmount } from "@/lib/planner";
import { updatePlanner, usePlanner } from "@/lib/planner-store";
import { loadPrefs } from "@/lib/prefs";
import { PROVINCE_PREF, referenceArea } from "@/lib/reference-geography";
import {
  itemName,
  money,
  thumbSrc,
  unitPriceText,
  formatShortDay,
} from "@/lib/format";
import type { ItemDetail } from "@/lib/types";
import { categoryLabel } from "@/lib/categories";
import CartBenchmark from "./CartBenchmark";
import CartIcon from "./CartIcon";
import PriceTag from "./PriceTag";
import Thumb from "./Thumb";
import { FROM_LIST_FLAG } from "./BackLink";
interface CartData {
  items: ItemDetail[];
  generation: string | null;
  scopes: Record<number, string>;
}
const EMPTY: CartData = { items: [], generation: null, scopes: {} };
function CartQuantity({
  name,
  amount,
  onChange,
  fractional,
  maxAmount,
}: {
  name: string;
  amount: number | null;
  onChange: (n: number) => void;
  fractional: boolean;
  maxAmount: number;
}) {
  const [draft, setDraft] = useState(amount == null ? "" : String(amount));
  useEffect(() => setDraft(amount == null ? "" : String(amount)), [amount]);
  return (
    <div
      className="cart-quantity"
      role="group"
      aria-label={`Quantity for ${name}`}
    >
      <button
        type="button"
        aria-label={`Decrease quantity for ${name}`}
        disabled={amount == null || amount <= (fractional ? 0.01 : 1)}
        onClick={() => onChange(Math.max(fractional ? 0.01 : 1, amount! - 1))}
      >
        −
      </button>
      <input
        type="number"
        aria-label={`Quantity for ${name}`}
        min={fractional ? "0.01" : "1"}
        max={maxAmount}
        step={fractional ? "any" : "1"}
        value={draft}
        placeholder="Qty"
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (
            Number.isFinite(n) &&
            n > 0 &&
            n <= maxAmount &&
            (fractional || Number.isInteger(n))
          )
            onChange(n);
        }}
        onBlur={() => setDraft(amount == null ? "" : String(amount))}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <button
        type="button"
        aria-label={`Increase quantity for ${name}`}
        disabled={(amount ?? 0) >= maxAmount}
        onClick={() => onChange(Math.min(maxAmount, (amount ?? 0) + 1))}
      >
        +
      </button>
    </div>
  );
}
export default function ShoppingPlanner() {
  const { state, error: storageError } = usePlanner();
  const [data, setData] = useState<CartData>(EMPTY),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [undo, setUndo] = useState<{
    name: string;
    entries: RemovedEntry[];
  } | null>(null);
  const [context, setContext] = useState({ postal: "", province: "" }),
    [revision, setRevision] = useState(0),
    [ready, setReady] = useState(false);
  const idsKey = cartIds(state).join(",");
  useEffect(() => {
    function refresh() {
      const prefs = new URLSearchParams(loadPrefs() ?? "");
      let province = prefs.get("province") ?? "";
      try {
        province = localStorage.getItem(PROVINCE_PREF) ?? province;
      } catch {
        /* Storage error is reported by the shared store. */
      }
      const postal = (prefs.get("postal") ?? "")
        .replace(/\s/g, "")
        .toUpperCase();
      setContext({
        postal: /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal) ? postal : "",
        province: referenceArea(province),
      });
      setRevision((v) => v + 1);
      setReady(true);
    }
    refresh();
    const events = [
      "focus",
      "storage",
      "flyer:benchmark-choice",
      "flyer:datasets-changed",
    ];
    events.forEach((e) => window.addEventListener(e, refresh));
    const timer = setInterval(refresh, 300000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, refresh));
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const ac = new AbortController();
    setLoading(true);
    setError("");
    async function check() {
      try {
        const ids = idsKey ? idsKey.split(",") : [],
          merged: CartData = { items: [], generation: null, scopes: {} };
        let first = true,
          mixed = false;
        for (let i = 0; i < ids.length; i += 100) {
          const qs = new URLSearchParams({
            ids: ids.slice(i, i + 100).join(","),
            ...context,
          });
          const res = await fetch(`/api/cart?${qs}`, {
            cache: "no-store",
            signal: ac.signal,
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error);
          if (!first && merged.generation !== body.generation) mixed = true;
          merged.generation = body.generation;
          first = false;
          merged.items.push(...body.items);
          Object.assign(merged.scopes, body.scopes);
        }
        if (mixed) {
          merged.generation = null;
          merged.items = merged.items.map((i) => ({ ...i, benchmark: null }));
        }
        if (!ac.signal.aborted) setData(merged);
      } catch (e) {
        if (!ac.signal.aborted) {
          setError((e as Error).message);
          setData((previous) => ({
            ...previous,
            generation: null,
            items: previous.items.map((item) => ({ ...item, benchmark: null })),
          }));
        }
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }
    void check();
    return () => ac.abort();
  }, [idsKey, context.postal, context.province, revision, ready]);
  const current = new Map(data.items.map((i) => [i.item_id, i]));
  function itemHref(id: number) {
    const qs = new URLSearchParams();
    if (context.postal) qs.set("postal", context.postal);
    if (context.province) qs.set("province", context.province);
    return `/item/${id}${qs.size ? `?${qs}` : ""}`;
  }
  function rememberCartReturn() {
    try {
      sessionStorage.setItem(FROM_LIST_FLAG, "1");
    } catch {
      /* The ordinary Back link remains available. */
    }
  }
  const rows = cartRows(state, current).sort((a, b) =>
    a.item.merchant.localeCompare(b.item.merchant),
  );
  const quotes = rows.map((row) =>
    row.amount == null ||
    loading ||
    !!error ||
    !ready ||
    !current.get(row.item.item_id)?.is_current
      ? null
      : quote(row.item, { amount: row.amount, unit: "offer" }),
  );
  const priced = quotes.filter((q) => q?.cost != null),
    total = priced.reduce((n, q) => n + q!.cost!, 0);
  const stores = new Map<string, { total: number; missing: number }>();
  rows.forEach((row, i) => {
    const group = stores.get(row.item.merchant) ?? { total: 0, missing: 0 };
    if (quotes[i]?.cost != null) group.total += quotes[i]!.cost!;
    else group.missing++;
    stores.set(row.item.merchant, group);
  });
  function amount(item: ItemDetail | (typeof rows)[number]["item"], n: number) {
    if (!validAmount(n)) return;
    if (!updatePlanner((p) => setCartAmount(p, item, n)))
      setMessage("Could not update the quantity. Check browser storage.");
  }
  function remove(id: number, name: string) {
    const entries = removedEntries(state, id);
    if (updatePlanner((p) => removeCartItem(p, id))) {
      setUndo({ name, entries });
      setMessage("");
    } else setMessage("Could not remove this item. Check browser storage.");
  }
  return (
    <>
      <main className="cart-page" aria-busy={loading}>
        <div className="cart-heading">
          <div>
            <p className="eyebrow">Shopping list</p>
            <h1>Your cart</h1>
            <p>
              {rows.length} {rows.length === 1 ? "item" : "items"} · saved on
              this device
            </p>
          </div>
          <button
            className="cart-icon-button"
            type="button"
            aria-label="Refresh cart prices"
            title="Refresh prices"
            disabled={loading || !rows.length}
            onClick={() => setRevision((v) => v + 1)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="M20 7v5h-5M4 17v-5h5" />
              <path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" />
            </svg>
          </button>
        </div>
        {storageError ? (
          <p className="notice" role="alert">
            {storageError}
          </p>
        ) : null}
        {error ? (
          <p className="notice" role="alert">
            {error} Showing last available prices; benchmark comparisons are
            unavailable.
          </p>
        ) : null}
        {message ? (
          <p className="notice" role="status">
            {message}
          </p>
        ) : null}
        {undo ? (
          <div className="cart-undo" role="status">
            <span>Removed {undo.name}.</span>
            <button
              className="link-btn"
              onClick={() => {
                if (updatePlanner((p) => restoreCartItem(p, undo.entries)))
                  setUndo(null);
                else setMessage("Could not restore this item.");
              }}
            >
              Undo
            </button>
          </div>
        ) : null}
        {!rows.length ? (
          <section className="cart-empty">
            <CartIcon />
            <h2>Your cart is empty</h2>
            <p>Tap the cart icon on a flyer item to save it here.</p>
            <Link href="/" className="btn btn--primary">
              Browse flyers
            </Link>
          </section>
        ) : (
          <>
            <div className="cart-summary">
              <div>
                <span>
                  {priced.length === rows.length
                    ? "Estimated total"
                    : "Estimated partial total"}
                </span>
                <strong>
                  {loading || !ready
                    ? "Checking…"
                    : error
                      ? "Unavailable"
                      : !priced.length
                        ? "Price check needed"
                        : money(total)}
                </strong>
              </div>
              <p>
                {loading
                  ? "Updating prices and benchmarks…"
                  : rows.length - priced.length
                    ? `Includes ${priced.length} of ${rows.length} items. ${rows.length - priced.length} need a price or quantity check. Before taxes and deposits.`
                    : "Before taxes and deposits"}
              </p>
            </div>
            <ul className="cart-list" aria-label="Cart items">
              {rows.map((row, index) => {
                const item = row.item,
                  live = current.get(item.item_id),
                  name = itemName(item),
                  src = thumbSrc(item);
                const b =
                  loading || error || !live?.is_current
                    ? null
                    : cartBenchmark(
                        live,
                        data.generation,
                        data.scopes[item.item_id],
                      );
                const offerStatus = cartOfferStatus(
                  item,
                  live,
                  ready && !loading && !error,
                );
                const unit = unitPriceText({ ...item, benchmark: b });
                const q = quotes[index];
                const quantityBasis = cartQuantityBasis(item);
                const expired =
                  item.valid_to && Date.parse(item.valid_to) < Date.now();
                const upcoming =
                  item.valid_from && Date.parse(item.valid_from) > Date.now();
                const group = stores.get(item.merchant)!;
                return (
                  <Fragment key={item.item_id}>
                    {index === 0 ||
                    rows[index - 1].item.merchant !== item.merchant ? (
                      <li className="cart-store-heading">
                        <h2>{item.merchant}</h2>
                        <p>
                          {loading || error
                            ? "Subtotal unverified"
                            : group.total === 0
                              ? "Price check needed"
                              : `${group.missing ? "Partial subtotal" : "Subtotal"}: ${money(group.total)}${group.missing ? ` · ${group.missing} need checking` : ""}`}
                        </p>
                      </li>
                    ) : null}
                    <li className="cart-row">
                      <Link
                        className="cart-thumb"
                        href={itemHref(item.item_id)}
                        onClick={rememberCartReturn}
                        tabIndex={-1}
                        aria-hidden="true"
                      >
                        <Thumb
                          key={src ?? "none"}
                          src={src}
                          category={item.category}
                          name={name}
                        />
                      </Link>
                      <div className="cart-item-info">
                        <p className="cart-store">{item.merchant}</p>
                        <h2>
                          <Link
                            href={itemHref(item.item_id)}
                            onClick={rememberCartReturn}
                          >
                            {name}
                          </Link>
                        </h2>
                        {item.category_basis === "manual" ? (
                          <p className="tag">
                            {categoryLabel(item.category)} (manual)
                          </p>
                        ) : null}
                        {offerStatus ? (
                          <p className="cart-offer-status">{offerStatus}</p>
                        ) : null}
                        <div className="cart-item-price">
                          <PriceTag item={item} />
                          {unit && b?.flyer_price == null ? (
                            <span>{unit} (calculated)</span>
                          ) : null}
                        </div>
                        <p className="cart-sale-date">
                          {upcoming
                            ? `Starts ${formatShortDay(item.valid_from)}`
                            : expired
                              ? `Sale ended ${formatShortDay(item.valid_to)}`
                              : dateOnly(item.valid_to) === today()
                                ? "Ends today"
                                : item.valid_to
                                  ? `Sale ends ${formatShortDay(item.valid_to)}`
                                  : "Sale end date unavailable"}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="cart-icon-button cart-remove"
                        aria-label={`Remove ${name} from cart`}
                        title="Remove from cart"
                        onClick={() => remove(item.item_id, name)}
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.7"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" />
                        </svg>
                      </button>
                      <div className="cart-row-comparison">
                        {loading ? (
                          <p className="cart-no-reference">
                            Updating benchmark…
                          </p>
                        ) : (
                          <CartBenchmark benchmark={b} />
                        )}
                      </div>
                      <div className="cart-row-bottom">
                        <div>
                          <p className="quantity-basis">
                            {quantityBasis.label}
                          </p>
                          <CartQuantity
                            name={name}
                            amount={
                              row.amount == null
                                ? null
                                : row.amount * quantityBasis.scale
                            }
                            fractional={quantityBasis.fractional}
                            maxAmount={10000 * quantityBasis.scale}
                            onChange={(n) =>
                              amount(item, n / quantityBasis.scale)
                            }
                          />
                        </div>
                        <p className="cart-line-total">
                          {q?.cost != null
                            ? money(q.cost)
                            : "Price check needed"}
                        </p>
                      </div>
                      {q?.warnings.length ? (
                        <p className="cart-row-note">
                          {q.warnings
                            .join(" · ")
                            .replaceAll(
                              "before your shopping day",
                              "before today",
                            )
                            .replaceAll(
                              "after your shopping day",
                              "after today",
                            )
                            .replaceAll("on the shopping day", "today")}
                        </p>
                      ) : row.amount == null ? (
                        <p className="cart-row-note">
                          Set the number of flyer offers to include this item in
                          the total.
                        </p>
                      ) : !live && !loading && !error ? (
                        <p className="cart-row-note">
                          This saved offer is no longer available in the current
                          data.
                        </p>
                      ) : null}
                    </li>
                  </Fragment>
                );
              })}
            </ul>
            <p className="cart-footnote">
              Differences are calculated against the dated StatCan average, not
              a store’s regular price. Quantities count the offers shown in the
              flyer.
            </p>
            <Link href="/" className="btn cart-continue">
              Continue browsing
            </Link>
          </>
        )}
      </main>
    </>
  );
}
