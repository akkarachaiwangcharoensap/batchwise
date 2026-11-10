"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cacheGet, cacheSet, invalidateResults } from "@/lib/cache";
import { loadItems } from "@/lib/browse-data";
import type { ApiError, ItemsResponse } from "@/lib/types";
import { DATA_CHANGED } from "./DataPanel";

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
  const [data, setData] = useState<ItemsResponse | null>(null);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const complete = useRef<{
    key: string;
    revision: number;
    data: ItemsResponse;
  } | null>(null);
  useEffect(() => {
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
    const timer =
      refreshMs > 0 ? window.setInterval(revalidate, refreshMs) : null;
    window.addEventListener(DATA_CHANGED, revalidate);
    window.addEventListener("focus", revalidate);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener(DATA_CHANGED, revalidate);
      window.removeEventListener("focus", revalidate);
    };
  }, [refreshMs]);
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
    loadItems(filterKey, limit, ac.signal, previous)
      .then((body) => {
        if (ac.signal.aborted) return;
        complete.current = { key: filterKey, revision, data: body };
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
          });
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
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
