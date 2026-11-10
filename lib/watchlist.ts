import { storedQuantityProblem } from "./benchmark-display";
import type { FlyerItem } from "./types";
import { addDeal, dateOnly, today, type PlannerState } from "./planner";
const normalized = (s: string | null | undefined) =>
  (s ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
export function activeOffer(item: FlyerItem, day = today()): boolean {
  const start = dateOnly(item.valid_from),
    end = dateOnly(item.valid_to);
  return !!start && !!end && start <= day && end >= day;
}
/** Deliberately narrow: no fuzzy identity or package-size inference. */
export function sameProduct(a: FlyerItem, b: FlyerItem): boolean {
  return (
    !storedQuantityProblem(a) &&
    !storedQuantityProblem(b) &&
    !!a.brand?.trim() &&
    !!a.calc_basis?.trim() &&
    a.storage !== "unknown" &&
    [
      "name",
      "brand",
      "merchant",
      "storage",
      "calc_basis",
      "calc_unit",
      "description",
      "pre_price_text",
      "post_price_text",
      "sale_story",
    ].every(
      (key) =>
        normalized(a[key as keyof FlyerItem] as string) ===
        normalized(b[key as keyof FlyerItem] as string),
    )
  );
}
export function watchIds(p: PlannerState): number[] {
  return [
    ...new Set(
      p.lists.flatMap((l) =>
        l.entries.flatMap((e) => (e.deal ? [e.deal.item_id] : [])),
      ),
    ),
  ];
}
export function deleteGroup(p: PlannerState, id: string): PlannerState {
  if (p.lists.length < 2) return p;
  const source = p.lists.find((l) => l.id === id);
  const target = p.lists.find((l) => l.id !== id)!;
  if (!source || target.entries.length + source.entries.length > 200)
    throw new Error(
      "The destination group is full. Move items to another group first.",
    );
  return {
    ...p,
    activeList: p.activeList === id ? target.id : p.activeList,
    lists: p.lists
      .filter((l) => l.id !== id)
      .map((l) =>
        l.id === target.id
          ? { ...l, entries: [...l.entries, ...source.entries] }
          : l,
      ),
  };
}

/** A recycled row ID must not turn a saved offer into a different product. */
export function sameSavedOffer(a: FlyerItem, b: FlyerItem): boolean {
  return (
    a.item_id === b.item_id &&
    ["name", "brand", "merchant", "storage", "valid_from", "valid_to"].every(
      (key) =>
        normalized(a[key as keyof FlyerItem] as string) ===
        normalized(b[key as keyof FlyerItem] as string),
    )
  );
}

export function saveToGroup(
  p: PlannerState,
  item: FlyerItem,
  groupId: string,
): PlannerState {
  const group = p.lists.find((l) => l.id === groupId);
  if (!group || group.entries.some((e) => e.deal?.item_id === item.item_id))
    return p;
  const added = addDeal({ ...p, activeList: groupId }, item);
  return { ...added, activeList: p.activeList };
}
