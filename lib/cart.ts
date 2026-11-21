import type { Benchmark, FlyerItem, ItemDetail } from "./types";
import {
  addDeal,
  dateOnly,
  newId,
  quote,
  snapshot,
  today,
  type ListEntry,
  type PlannerState,
} from "./planner";
import { choiceKey, loadChoice } from "./benchmark-display";
import {
  CUSTOM_PREFIX,
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "./custom-references";
import { customComparison } from "./custom-comparison";
import { readUserValue } from "./user-data/client";

export interface CartRow {
  item: FlyerItem;
  amount: number | null;
}

/** Keep stored offer quantities intact while displaying an explicit source rate in its own unit. */
export function cartQuantityBasis(item: FlyerItem): {
  label: string;
  scale: number;
  fractional: boolean;
} {
  const rate = /priced per (\d+(?:\.\d+)?) (kg|g|lbs?|oz|ml|l)\b/i.exec(
    item.calc_basis ?? "",
  );
  if (rate && Number(rate[1]) > 0) {
    const unit = rate[2].toLowerCase();
    return {
      label:
        unit === "l"
          ? "L"
          : unit === "ml"
            ? "mL"
            : unit === "lbs"
              ? "lb"
              : unit,
      scale: Number(rate[1]),
      fractional: true,
    };
  }
  const groups = /^\s*(\d+)\s*\//.exec(item.pre_price_text ?? "");
  return {
    label: groups
      ? `Offers (${groups[1]} items each)`
      : /package size|count '|dozen/.test(item.calc_basis ?? "")
        ? "Packages"
        : "Flyer offers",
    scale: 1,
    fractional: false,
  };
}
export function cartIds(p: PlannerState): number[] {
  return [
    ...new Set(
      p.lists.flatMap((l) =>
        l.entries
          .filter((e) => !e.checked && e.deal)
          .map((e) => e.deal!.item_id),
      ),
    ),
  ];
}
/** Old lists remain stored; their unchecked flyer selections appear in one cart. */
export function cartRows(
  p: PlannerState,
  current: Map<number, FlyerItem> = new Map(),
): CartRow[] {
  const rows = new Map<number, CartRow>();
  for (const list of p.lists)
    for (const e of list.entries) {
      if (e.checked || !e.deal) continue;
      const item = current.get(e.deal.item_id) ?? e.deal;
      const amount =
        e.unit === "offer"
          ? e.amount
          : quote(
              item,
              e,
              dateOnly(item.valid_from) ?? dateOnly(item.valid_to) ?? today(),
            ).offers;
      const previous = rows.get(item.item_id);
      rows.set(item.item_id, {
        item,
        amount:
          amount == null || previous?.amount === null
            ? null
            : (previous?.amount ?? 0) + amount,
      });
    }
  return [...rows.values()];
}
export function removeCartItem(p: PlannerState, id: number): PlannerState {
  return {
    ...p,
    lists: p.lists.map((l) => ({
      ...l,
      entries: l.entries.filter((e) => e.checked || e.deal?.item_id !== id),
    })),
  };
}
export function toggleCartItem(p: PlannerState, item: FlyerItem): PlannerState {
  return cartIds(p).includes(item.item_id)
    ? removeCartItem(p, item.item_id)
    : addDeal(p, item);
}
export function setCartAmount(
  p: PlannerState,
  item: FlyerItem,
  amount: number,
): PlannerState {
  const original = removedEntries(p, item.item_id)[0];
  const next = removeCartItem(p, item.item_id);
  const entry: ListEntry = {
    id: original?.entry.id ?? newId(),
    name: item.name || "Unnamed flyer item",
    query: item.name.slice(0, 100),
    checked: false,
    unit: "offer",
    amount,
    deal: snapshot(item),
  };
  return {
    ...next,
    lists: next.lists.map((l) => {
      if (l.id !== (original?.listId ?? next.activeList)) return l;
      const entries = [...l.entries];
      entries.splice(
        Math.min(original?.index ?? entries.length, entries.length),
        0,
        entry,
      );
      return { ...l, entries };
    }),
  };
}
export interface RemovedEntry {
  listId: string;
  entry: ListEntry;
  index: number;
}
export function removedEntries(p: PlannerState, id: number): RemovedEntry[] {
  return p.lists.flatMap((l) =>
    l.entries.flatMap((entry, index) =>
      !entry.checked && entry.deal?.item_id === id
        ? [{ listId: l.id, entry, index }]
        : [],
    ),
  );
}
export function restoreCartItem(
  p: PlannerState,
  removed: RemovedEntry[],
): PlannerState {
  const id = removed[0]?.entry.deal?.item_id;
  if (!id || cartIds(p).includes(id)) return p;
  return {
    ...p,
    lists: p.lists.map((l) => {
      const entries = [...l.entries];
      for (const r of removed
        .filter(
          (r) =>
            r.listId === l.id ||
            (!p.lists.some((v) => v.id === r.listId) && l.id === p.activeList),
        )
        .sort((a, b) => a.index - b.index))
        entries.splice(Math.min(r.index, entries.length), 0, r.entry);
      return { ...l, entries };
    }),
  };
}
/** Personal choices are only shown against the same item facts, source generation and region. */
export function cartBenchmark(
  item: FlyerItem,
  generation: string | null,
  scope: string,
): Benchmark | null {
  const choice = loadChoice(choiceKey(item));
  if (!choice) return item.benchmark ?? null;
  if (!choice.productId) return null;
  if (choice.productId.startsWith(CUSTOM_PREFIX)) {
    try {
      return customComparison(
        item,
        choice,
        parseCustomReferences(readUserValue(CUSTOM_REFERENCES_KEY)).find(
          (r) => r.id === choice.productId,
        ),
      );
    } catch {
      return null;
    }
  }
  if (
    choice.generation !== generation ||
    choice.offerRevision !== item.offer_revision ||
    !choice.benchmark ||
    choice.benchmark.requested_scope !== scope
  )
    return null;
  const b = choice.benchmark;
  if (
    !b.product_id ||
    typeof b.product_name !== "string" ||
    typeof b.geography !== "string" ||
    typeof b.reference_month !== "string" ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(b.reference_month) ||
    typeof b.benchmark_price !== "number" ||
    !Number.isFinite(b.benchmark_price) ||
    b.benchmark_price <= 0
  )
    return null;
  return b;
}

/** Date evidence is useful offline; absence is only conclusive after a successful lookup. */
export function cartOfferStatus(
  item: FlyerItem,
  live: ItemDetail | undefined,
  verified: boolean,
  now = Date.now(),
): string | null {
  if (item.valid_to && Date.parse(item.valid_to) < now)
    return "Expired offer · saved from an older flyer. Excluded from total.";
  if (item.valid_from && Date.parse(item.valid_from) > now)
    return "Upcoming offer · not active yet. Excluded from total.";
  if (!verified) return "Offer availability unverified. Excluded from total.";
  if (!live)
    return "Offer no longer in the data · showing your saved copy. Excluded from total.";
  if (!live.is_current)
    return "Inactive offer · price needs checking. Excluded from total.";
  return null;
}
