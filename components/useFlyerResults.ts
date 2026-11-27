"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cacheGet, cacheSet, invalidateResults } from "@/lib/cache";
import { loadItems } from "@/lib/browse-data";
import type { ApiError, ItemsResponse } from "@/lib/types";
import { DATA_CHANGED } from "./useDatasetRefresh";
import {
  comparisonInputSignature,
  userDataStatus,
} from "@/lib/user-data/client";

export function useFlyerResults(
  filterKey: string,
  limit: number,
  restoring: boolean,
  refreshMs = 0,
) {
  const apiQuery = useMemo(() => {
    const p = new URLSearchParams(filterKey);
    p.set("limit", String(limit));
    return p.toString();
  }, [filterKey, limit]);
  const averageActive = ["below", "above"].includes(
    new URLSearchParams(filterKey).get("average") ?? "",
  );
  const [data, setData] = useState<ItemsResponse | null>(null);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const lastFetched = useRef(0);
  const inFlight = useRef(false);
  const complete = useRef<{
    key: string;
    revision: number;
    data: ItemsResponse;
  } | null>(null);
  useEffect(() => {
    let referenceSignature = comparisonInputSignature();
    const revalidate = () => {
      complete.current = null;
      invalidateResults();
      setData((old) =>
        old
          ? {
              ...old,
              meta: { ...old.meta, benchmarksVerified: false },
              items: old.items.map((item) => ({ ...item, benchmark: null })),
            }
          : old,
      );
      setRevision((n) => n + 1);
    };
    const revalidateIfStale = () => {
      if (
        averageActive ||
        document.visibilityState === "hidden" ||
        inFlight.current ||
        Date.now() - lastFetched.current < (refreshMs || 60_000)
      )
        return;
      revalidate();
    };
    const timer =
      refreshMs > 0 && !averageActive
        ? window.setInterval(revalidateIfStale, refreshMs)
        : null;
    const referenceChanged = () => {
      if (userDataStatus().pending) return;
      const next = comparisonInputSignature();
      if (next === referenceSignature) return;
      referenceSignature = next;
      revalidate();
    };
    window.addEventListener(DATA_CHANGED, revalidate);
    if (averageActive)
      window.addEventListener("flyer:benchmark-choice", referenceChanged);
    window.addEventListener("focus", revalidateIfStale);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener(DATA_CHANGED, revalidate);
      window.removeEventListener("flyer:benchmark-choice", referenceChanged);
      window.removeEventListener("focus", revalidateIfStale);
    };
  }, [refreshMs, averageActive]);
  useEffect(() => {
    if (restoring) return;
    const ac = new AbortController();
    const cached = cacheGet(apiQuery);
    const hit = complete.current;
    const previous =
      hit?.key === filterKey &&
      hit.revision === revision &&
      hit.data.items.length < limit
        ? hit.data
        : null;
    if (cached) {
      setData(cached);
      setShownKey(apiQuery);
      setError(null);
    }
    setLoading(true);
    setError(null);
    setRefreshFailed(false);
    inFlight.current = true;
    loadItems(
      filterKey,
      limit,
      AbortSignal.any([ac.signal, AbortSignal.timeout(15_000)]),
      previous,
    )
      .then((body) => {
        if (ac.signal.aborted) return;
        complete.current = { key: filterKey, revision, data: body };
        lastFetched.current = Date.now();
        cacheSet(apiQuery, body);
        setData(body);
        setShownKey(apiQuery);
        setError(null);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        if (cached || previous) setRefreshFailed(true);
        else
          setError({
            error: e?.error ?? "Couldn’t load flyer items.",
            hint: e?.hint,
            code: e?.code,
          });
      })
      .finally(() => {
        if (!ac.signal.aborted) {
          inFlight.current = false;
          setLoading(false);
        }
      });
    return () => {
      ac.abort();
      inFlight.current = false;
    };
  }, [apiQuery, filterKey, limit, restoring, revision]);
  return {
    data,
    error,
    refreshFailed,
    loading,
    dimmed: loading && shownKey !== apiQuery,
    matchesQuery: shownKey === apiQuery,
    retry: () => setRevision((n) => n + 1),
  };
}
