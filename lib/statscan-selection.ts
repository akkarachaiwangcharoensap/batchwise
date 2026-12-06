export const STATSCAN_LIST_KEY = "flyer:statscan-list:v1";
export const STATSCAN_LIST_LIMIT = 100;

export function parseStatscanSelection(raw: string | null): string[] {
  if (raw === null) return [];
  const ids: unknown = JSON.parse(raw);
  if (
    !Array.isArray(ids) ||
    ids.length > STATSCAN_LIST_LIMIT ||
    !ids.every((id) => typeof id === "string" && /^[1-9]\d{0,11}$/.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw new Error("Select up to 100 distinct Statistics Canada products.");
  return ids;
}
