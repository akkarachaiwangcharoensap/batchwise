"use client";
import Link from "next/link";
import { useState } from "react";
import type { FlyerItem } from "@/lib/types";
import { itemName } from "@/lib/format";
import { cartIds, toggleCartItem } from "@/lib/cart";
import { updatePlanner, usePlanner } from "@/lib/planner-store";
import CartIcon from "./CartIcon";
export function PlannerLink() {
  const { state } = usePlanner();
  const count = cartIds(state).length;
  return (
    <Link
      href="/plan"
      className="planner-link"
      title="View cart"
      aria-label={`Shopping cart${count ? `, ${count} items` : ""}`}
    >
      <CartIcon />
      <span className="cart-link-label">Cart</span>
      {count > 0 ? <span className="badge">{count}</span> : null}
    </Link>
  );
}
export default function PlannerActions({ item }: { item: FlyerItem }) {
  const { state, error } = usePlanner();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const added = cartIds(state).includes(item.item_id);
  const label = `${added ? "Remove" : "Add"} ${itemName(item)} ${added ? "from" : "to"} cart`;
  return (
    <div className="planner-item-actions">
      <button
        type="button"
        className="cart-toggle"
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
      </button>
      {message ? (
        <p
          className={failed ? "mt-1 text-xs text-amber-900" : "sr-only"}
          role="status"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
