import type { FlyerItem } from "./types";

export function containsOffer(item: FlyerItem, id: number): boolean {
  return (
    item.item_id === id || !!item.comparison_group?.source_item_ids.includes(id)
  );
}

/** Prefer the selected source ID without losing links to its repeated appearances. */
export function comparisonOffers(
  candidates: FlyerItem[],
  selected: FlyerItem | null,
): FlyerItem[] {
  const groups = new Map<string, FlyerItem>();
  for (const candidate of candidates) {
    const key = candidate.comparison_group?.key ?? `item:${candidate.item_id}`;
    const prior = groups.get(key);
    if (prior?.comparison_group && candidate.comparison_group) {
      groups.set(key, {
        ...prior,
        comparison_group: {
          key,
          source_item_ids: [
            ...new Set([
              ...prior.comparison_group.source_item_ids,
              ...candidate.comparison_group.source_item_ids,
            ]),
          ],
        },
      });
    } else if (!prior) groups.set(key, candidate);
  }
  if (!selected) return [...groups.values()];
  const match = [...groups.entries()].find(
    ([, candidate]) =>
      containsOffer(candidate, selected.item_id) ||
      (selected.comparison_group &&
        candidate.comparison_group?.key === selected.comparison_group.key),
  );
  if (!match)
    return [
      selected,
      ...[...groups.values()].filter(
        (item) => item.item_id !== selected.item_id,
      ),
    ];
  const [key, candidate] = match;
  groups.delete(key);
  return [
    {
      ...selected,
      comparison_group: candidate.comparison_group
        ? {
            key: candidate.comparison_group.key,
            source_item_ids: [
              ...new Set([
                ...candidate.comparison_group.source_item_ids,
                selected.item_id,
              ]),
            ],
          }
        : selected.comparison_group,
    },
    ...groups.values(),
  ];
}

/** A 48-hour age cue is descriptive; it never filters valid stored offers. */
export function fetchAge(at: string | null | undefined, now = Date.now()) {
  const time = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(time) || time > now + 5 * 60_000)
    return { text: "Fetch time unavailable", older: false, at: null };
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  const age =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min ago`
        : minutes < 1440
          ? `${Math.floor(minutes / 60)} hr ago`
          : `${Math.floor(minutes / 1440)} ${minutes < 2880 ? "day" : "days"} ago`;
  const older = minutes >= 48 * 60;
  return {
    text: `Fetched ${age}${older ? " · older data" : ""}`,
    older,
    at: new Date(time).toISOString(),
  };
}
