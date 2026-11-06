// Remembers the filters a person chose, so the page opens the way they left it.
//  - Filters live in localStorage (kept between visits).
//  - The search text lives in sessionStorage only: it follows you around this browsing
//    session but isn't resurrected days later, when it would look like a mystery filter.
// The URL stays the source of truth; this only restores it when the page opens bare.

const FILTERS_KEY = "flyer:filters:v1";
const QUERY_KEY = "flyer:q:v1";

export const FILTER_PARAMS = [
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
  const saved = safe(() => localStorage.getItem(FILTERS_KEY), null);
  if (saved === null) {
    const province = safe(
      () => localStorage.getItem("flyer:reference-province:v1"),
      null,
    );
    return province ? new URLSearchParams({ province }).toString() : null;
  }
  const params = new URLSearchParams(saved);
  const referenceProvince = safe(
    () => localStorage.getItem("flyer:reference-province:v1"),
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
  safe(() => localStorage.setItem(FILTERS_KEY, params.toString()), undefined);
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
  safe(() => localStorage.removeItem("flyer:reference-province:v1"), undefined);
}
