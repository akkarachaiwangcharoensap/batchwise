"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FlyerItem } from "@/lib/types";
import { itemName } from "@/lib/format";
import { watchIds, saveToGroup } from "@/lib/watchlist";
import { updatePlanner, usePlanner } from "@/lib/planner-store";
import CartIcon from "./CartIcon";
export function PlannerLink({ active = false }: { active?: boolean }) {
  const { state } = usePlanner();
  const count = state.lists.reduce((n, list) => n + list.entries.length, 0);
  return (
    <Link
      href="/plan"
      className="planner-link"
      aria-current={active ? "page" : undefined}
      title="View watchlist"
      aria-label={`Deal watchlist${count ? `, ${count} items` : ""}`}
    >
      <CartIcon />
      <span className="cart-link-label">
        <span className="cart-link-label__full">Watchlist</span>
        <span className="cart-link-label__short">List</span>
      </span>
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
  const added = watchIds(state).includes(item.item_id);
  const label = `${added ? "Remove" : "Add"} ${itemName(item)} ${added ? "from" : "to"} watchlist`;
  return (
    <div
      className={`planner-item-actions${showLabel ? " planner-item-actions--labelled" : ""}`}
    >
      <button
        type="button"
        className={`cart-toggle${showLabel ? " cart-toggle--labelled" : ""}`}
        aria-pressed={added}
        aria-label={label}
        title={
          error ||
          (added
            ? label
            : `Save to ${state.lists.find((l) => l.id === state.activeList)!.name}`)
        }
        disabled={!!error}
        onClick={() => {
          const ok = updatePlanner((p) =>
            watchIds(p).includes(item.item_id)
              ? {
                  ...p,
                  lists: p.lists.map((l) => ({
                    ...l,
                    entries: l.entries.filter(
                      (e) => e.deal?.item_id !== item.item_id,
                    ),
                  })),
                }
              : saveToGroup(p, item, p.activeList),
          );
          setFailed(!ok);
          setMessage(
            ok
              ? added
                ? "Removed from watchlist."
                : `Saved to ${state.lists.find((l) => l.id === state.activeList)!.name}.`
              : "Could not save your watchlist. Check the saved-data status.",
          );
        }}
      >
        <CartIcon state={added ? "added" : "add"} />
        {showLabel ? (
          <span>{added ? "In your watchlist" : "Add to watchlist"}</span>
        ) : null}
      </button>
      {state.lists.length > 1 && (
        <select
          className="save-group-select"
          aria-label={`Save ${itemName(item)} to group`}
          value=""
          disabled={!!error}
          onChange={(event) => {
            const id = event.target.value,
              group = state.lists.find((l) => l.id === id);
            if (!group) return;
            const ok = updatePlanner((p) => ({
              ...saveToGroup(p, item, id),
              activeList: id,
            }));
            setFailed(!ok);
            setMessage(
              ok
                ? `Saved to ${group.name}.`
                : "Could not save. Check the saved-data status or group capacity.",
            );
          }}
        >
          <option value="" disabled>
            Save to…
          </option>
          {state.lists.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
              {group.entries.some((e) => e.deal?.item_id === item.item_id)
                ? " ✓"
                : ""}
            </option>
          ))}
        </select>
      )}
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
              {message} <Link href="/plan">View watchlist</Link>
            </>
          )}
        </p>
      ) : null}
    </div>
  );
}
