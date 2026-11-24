// URL values win. Durable preferences use the hydrated database profile.
// Search text and navigation caches remain scoped to this browser session.
import { readUserValue, writeUserValue } from "./user-data/client";
import { FILTERS_KEY } from "./user-data/contract";

const QUERY_KEY = "flyer:q:v1";

export const FILTER_PARAMS = [
  "average",
  "not_expired",
  "period",
  "month",
  "week",
  "category",
  "storage",
  "merchant",
  "sort",
  "unit",
  "food",
  "confident",
  "strict",
  "postal",
  "province",
  "benchmark",
  "comparison",
  "benchmark_confidence",
];

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback; // storage can be blocked (private mode, disabled cookies)
  }
}

/** The saved query string, or null if nothing was ever saved (an empty string means "defaults"). */
export function loadPrefs(): string | null {
  const saved = safe(() => readUserValue(FILTERS_KEY), null);
  if (saved === null) {
    const province = safe(
      () => readUserValue("flyer:reference-province:v1"),
      null,
    );
    return province ? new URLSearchParams({ province }).toString() : null;
  }
  const params = new URLSearchParams(saved);
  const referenceProvince = safe(
    () => readUserValue("flyer:reference-province:v1"),
    null,
  );
  if (referenceProvince && !params.has("province"))
    params.set("province", referenceProvince);
  for (const key of [...params.keys()])
    if (!FILTER_PARAMS.includes(key)) params.delete(key);
  const q = safe(() => sessionStorage.getItem(QUERY_KEY), null);
  if (q) params.set("q", q);
  return params.toString();
}

export function savePrefs(queryString: string): void {
  const params = new URLSearchParams(queryString);
  const q = params.get("q");
  params.delete("q");
  params.delete("limit");
  params.delete("offset");
  safe(() => writeUserValue(FILTERS_KEY, params.toString()), undefined);
  safe(
    () =>
      q
        ? sessionStorage.setItem(QUERY_KEY, q)
        : sessionStorage.removeItem(QUERY_KEY),
    undefined,
  );
}

export function clearPrefs(): void {
  savePrefs("");
  safe(() => writeUserValue("flyer:reference-province:v1", null), undefined);
}
