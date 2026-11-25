import type { FlyerItem } from "./types";
import policy from "../data/curated/extraction-policy.json";

export const ANALYSIS_CATEGORIES: readonly string[] =
  policy.analysis_categories;

/** Analysis has a narrower scope than Browse's shopping-week grouping. */
export function analysisIneligibility(
  item: Pick<
    FlyerItem,
    | "category"
    | "valid_from"
    | "valid_to"
    | "flyer_valid_from"
    | "flyer_valid_to"
  >,
  now = Date.now(),
  categories: readonly string[] = ANALYSIS_CATEGORIES,
): string | null {
  if (!categories.includes(item.category))
    return "This category isn’t included in AI analysis.";
  const timestamp = (value: string | null | undefined) => {
    if (!value) return NaN;
    const iso = value.replace(" ", "T");
    const day = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
    if (
      !Number.isFinite(day) ||
      new Date(day).toISOString().slice(0, 10) !== iso.slice(0, 10)
    )
      return NaN;
    return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`);
  };
  for (const [first, last] of [
    [item.flyer_valid_from, item.flyer_valid_to],
    [item.valid_from, item.valid_to],
  ]) {
    if (!(timestamp(first) <= now && now <= timestamp(last)))
      return "AI analysis requires an active, non-expired flyer and offer.";
  }
  return null;
}
