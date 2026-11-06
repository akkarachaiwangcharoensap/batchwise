import type { ItemsResponse } from "./types";

// Small stale-while-revalidate cache for API responses. Going back from an item page shows
// the list instantly (and restores your scroll position) while fresh data loads behind it.

const PREFIX = "flyer:resp:v1:";
const INDEX = "flyer:resp:index";
const MAX_ENTRIES = 8;
const MAX_AGE_MS = 30 * 60_000;

const memory = new Map<string, { t: number; data: ItemsResponse }>();

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function cacheGet(key: string): ItemsResponse | null {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.t < MAX_AGE_MS) return hit.data;
  const raw = safe(() => sessionStorage.getItem(PREFIX + key), null);
  if (!raw) return null;
  const parsed = safe(() => JSON.parse(raw) as { t: number; data: ItemsResponse }, null);
  if (!parsed || Date.now() - parsed.t > MAX_AGE_MS) return null;
  memory.set(key, parsed);
  return parsed.data;
}

export function cacheSet(key: string, data: ItemsResponse): void {
  const entry = { t: Date.now(), data };
  memory.set(key, entry);
  safe(() => {
    const index: string[] = JSON.parse(sessionStorage.getItem(INDEX) ?? "[]");
    const next = [key, ...index.filter((k) => k !== key)];
    for (const old of next.slice(MAX_ENTRIES)) sessionStorage.removeItem(PREFIX + old);
    sessionStorage.setItem(INDEX, JSON.stringify(next.slice(0, MAX_ENTRIES)));
    sessionStorage.setItem(PREFIX + key, JSON.stringify(entry));
  }, undefined);
}

/** How many items were showing for a filter combination, so "Show more" survives a round trip. */
export function getLimit(filterKey: string): number | null {
  const v = safe(() => sessionStorage.getItem("flyer:limit:" + filterKey), null);
  return v ? parseInt(v, 10) || null : null;
}
export function setLimit(filterKey: string, limit: number): void {
  safe(() => sessionStorage.setItem("flyer:limit:" + filterKey, String(limit)), undefined);
}
