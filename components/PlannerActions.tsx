"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FlyerItem } from "@/lib/types";
import { itemName } from "@/lib/format";
import { cartIds, toggleCartItem } from "@/lib/cart";
import { updatePlanner, usePlanner } from "@/lib/planner-store";
import CartIcon from "./CartIcon";
export function PlannerLink({ active = false }: { active?: boolean }) {
  const { state } = usePlanner();
  const count = cartIds(state).length;
  return (
    <Link
      href="/plan"
      className="planner-link"
      aria-current={active ? "page" : undefined}
      title="View cart"
      aria-label={`Shopping cart${count ? `, ${count} items` : ""}`}
    >
      <CartIcon />
      <span className="cart-link-label">Cart</span>
      {count > 0 ? <span className="badge">{count}</span> : null}
    </Link>
  );
}
export default function PlannerActions({
  item,
  showLabel = false,
}: {
  item: FlyerItem;
  showLabel?: boolean;
}) {
  const { state, error } = usePlanner();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!message || failed) return;
    const timer = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [message, failed]);
  const added = cartIds(state).includes(item.item_id);
  const label = `${added ? "Remove" : "Add"} ${itemName(item)} ${added ? "from" : "to"} cart`;
  return (
    <div
      className={`planner-item-actions${showLabel ? " planner-item-actions--labelled" : ""}`}
    >
      <button
        type="button"
        className={`cart-toggle${showLabel ? " cart-toggle--labelled" : ""}`}
        aria-pressed={added}
        aria-label={label}
        title={error || label}
        disabled={!!error}
        onClick={() => {
          const ok = updatePlanner((p) => toggleCartItem(p, item));
          setFailed(!ok);
          setMessage(
            ok
              ? `${itemName(item)} ${added ? "removed from" : "added to"} cart.`
              : "Could not save your cart. Check browser storage.",
          );
        }}
      >
        <CartIcon state={added ? "added" : "add"} />
        {showLabel ? (
          <span>{added ? "In your cart" : "Add to cart"}</span>
        ) : null}
      </button>
      {message ? (
        <p
          className={
            failed
              ? "cart-action-message text-amber-900"
              : "cart-action-message"
          }
          role="status"
        >
          {failed ? (
            message
          ) : (
            <>
              {added ? "Added to cart." : "Removed from cart."}{" "}
              <Link href="/plan">View cart</Link>
            </>
          )}
        </p>
      ) : null}
    </div>
  );
}
