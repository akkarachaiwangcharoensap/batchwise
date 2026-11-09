"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CATEGORIES,
  NON_FOOD,
  SORT_OPTIONS,
  STORAGE_OPTIONS,
  UNIT_OPTIONS,
  categoryLabel,
  COMPARISON_LABELS,
} from "@/lib/categories";
import { getLimit, setLimit } from "@/lib/cache";
import { useFlyerResults } from "./useFlyerResults";
import { daysSince, formatDateTime } from "@/lib/format";
import { clearPrefs, loadPrefs, savePrefs } from "@/lib/prefs";
import Link from "next/link";
import { useDatasetRefresh } from "./useDatasetRefresh";
import FiltersPanel, { type FilterState } from "./FiltersPanel";
import ItemTile from "./ItemTile";

import ProvinceSelect from "./ProvinceSelect";
import { PlannerLink } from "./PlannerActions";
import {
  PROVINCE_PREF,
  referenceArea,
  REFERENCE_AREAS,
} from "@/lib/reference-geography";
const PAGE = 48;
const csv = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

function SkeletonGrid({ n = 12 }: { n?: number }) {
  return (
    <ul className="grid" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="tile tile--skeleton">
          <div className="tile__media skeleton" />
          <div className="tile__body">
            <span className="skeleton skeleton--line skeleton--short" />
            <span className="skeleton skeleton--line" />
            <span className="skeleton skeleton--line skeleton--short" />
            <span className="skeleton skeleton--price" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function FlyerBrowser() {
  useDatasetRefresh();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  // ---- filters live in the URL (shareable); they are also remembered between visits
  const state: FilterState = {
    benchmarkOnly: searchParams.get("benchmark") === "1",
    comparisons: csv(searchParams.get("comparison")),
    benchmarkHigh: searchParams.get("benchmark_confidence") !== "all",
    categories: csv(searchParams.get("category")),
    storage: csv(searchParams.get("storage")),
    merchants: csv(searchParams.get("merchant")),
    postal: searchParams.get("postal") ?? "",
    foodOnly: searchParams.get("food") !== "0",
    confidentOnly: searchParams.get("confident") === "1",
    strict: searchParams.get("strict") === "1",
  };
  const province = referenceArea(searchParams.get("province") ?? "");
  const q = searchParams.get("q") ?? "";
  const sort = searchParams.get("sort") ?? "name";
  const unit = searchParams.get("unit") ?? "per_100g";

  const setParams = useCallback(
    (patch: Record<string, string | null>) => {
      const p = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") p.delete(k);
        else p.set(k, v);
      }
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const toggleCsv = (
    key: string,
    current: string[],
    value: string,
    extra: Record<string, string | null> = {},
  ) => {
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    setParams({ [key]: next.join(",") || null, ...extra });
  };

  // ---- restore saved filters when the page opens bare, then keep them saved
  const [restoring, setRestoring] = useState(true);
  const restoreTarget = useRef<string | null>(null);
  useEffect(() => {
    if (!restoring) return;
    if (restoreTarget.current === null) {
      const saved = filterKey === "" ? loadPrefs() : null;
      if (saved) {
        restoreTarget.current = new URLSearchParams(saved).toString();
        router.replace(`${pathname}?${saved}`, { scroll: false });
        return;
      }
      restoreTarget.current = "";
      setRestoring(false);
      return;
    }
    if (filterKey === restoreTarget.current) setRestoring(false);
  }, [restoring, filterKey, pathname, router]);

  useEffect(() => {
    if (!restoring) savePrefs(filterKey);
  }, [restoring, filterKey]);

  // ---- search box (debounced); "/" focuses it
  const searchRef = useRef<HTMLInputElement>(null);
  const [qText, setQText] = useState(q);
  useEffect(() => setQText(q), [q]);
  useEffect(() => {
    if (qText === q) return;
    const t = setTimeout(() => setParams({ q: qText.trim() || null }), 250);
    return () => clearTimeout(t);
  }, [qText, q, setParams]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (
        e.key === "/" &&
        tag !== "INPUT" &&
        tag !== "SELECT" &&
        tag !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- data: show cached results at once, refresh behind them
  const [more, setMore] = useState<{ key: string | null; limit: number }>({
    key: null,
    limit: PAGE,
  });
  const limit =
    more.key === filterKey
      ? more.limit
      : ((typeof window !== "undefined" ? getLimit(filterKey) : null) ?? PAGE);
  const { data, error, refreshFailed, loading, dimmed, retry } =
    useFlyerResults(filterKey, limit, restoring);

  // ---- phone filter sheet
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!sheetOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
      if (e.key !== "Tab" || !sheetRef.current) return;
      const controls = Array.from(
        sheetRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input, select, summary, a[href], [tabindex='0']",
        ),
      ).filter((el) => el.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (
        e.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === sheetRef.current)
      ) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    sheetRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previousFocus?.focus();
    };
  }, [sheetOpen]);

  // ---- derived
  const categoryCounts = new Map(
    data?.facets.categories.map((f) => [f.value, f.count]),
  );
  const visibleCategories = CATEGORIES.filter(
    (c) =>
      (categoryCounts.get(c.key) ?? 0) > 0 || state.categories.includes(c.key),
  );
  const allCount = data
    ? data.facets.categories.reduce((n, f) => n + f.count, 0)
    : 0;
  const run = data?.meta.lastRun ?? null;
  const stale = run ? daysSince(run.finished_at) >= 8 : false;
  const problem = !!run && run.status !== "ok";

  const activeChips: { id: string; label: string; remove: () => void }[] = [
    ...(province
      ? [
          {
            id: "reference-province",
            label: `Reference: ${REFERENCE_AREAS.find((a) => a.code === province)?.name ?? province}`,
            remove: () => {
              setParams({ province: null });
              try {
                localStorage.removeItem(PROVINCE_PREF);
              } catch {
                /* Storage may be unavailable. */
              }
            },
          },
        ]
      : []),
    ...(state.benchmarkOnly
      ? [
          {
            id: "benchmark",
            label: "Has a reference",
            remove: () => setParams({ benchmark: null }),
          },
        ]
      : []),
    ...state.comparisons.map((c) => ({
      id: `benchmark-${c}`,
      label: COMPARISON_LABELS[c] ?? "Price comparison",
      remove: () =>
        setParams({
          comparison:
            state.comparisons.filter((v) => v !== c).join(",") || null,
        }),
    })),
    ...(!state.benchmarkHigh
      ? [
          {
            id: "benchmark-low",
            label: "Including tentative comparisons",
            remove: () => setParams({ benchmark_confidence: null }),
          },
        ]
      : []),
    ...state.categories.map((c) => ({
      id: `c-${c}`,
      label: categoryLabel(c),
      remove: () => toggleCsv("category", state.categories, c),
    })),
    ...state.storage.map((s) => ({
      id: `s-${s}`,
      label: STORAGE_OPTIONS.find((o) => o.key === s)?.label ?? s,
      remove: () => toggleCsv("storage", state.storage, s),
    })),
    ...state.merchants.map((m) => ({
      id: `m-${m}`,
      label: m,
      remove: () => toggleCsv("merchant", state.merchants, m),
    })),
    ...(q
      ? [{ id: "q", label: `“${q}”`, remove: () => setParams({ q: null }) }]
      : []),
    ...(state.postal
      ? [
          {
            id: "p",
            label: state.postal,
            remove: () => setParams({ postal: null }),
          },
        ]
      : []),
    ...(state.confidentOnly
      ? [
          {
            id: "conf",
            label: "Confident categories",
            remove: () => setParams({ confident: null }),
          },
        ]
      : []),
    ...(state.strict
      ? [
          {
            id: "strict",
            label: "Freshness stated",
            remove: () => setParams({ strict: null }),
          },
        ]
      : []),
    ...(!state.foodOnly
      ? [
          {
            id: "nf",
            label: "Including non-food",
            remove: () => setParams({ food: null }),
          },
        ]
      : []),
  ];
  const secondaryCount = activeChips.filter(
    (c) => !c.id.startsWith("c-") && c.id !== "q",
  ).length;
  const hasFilters = activeChips.length > 0 || sort !== "name";
  const resetAll = () => {
    clearPrefs();
    router.replace(pathname, { scroll: false });
  };

  return (
    <>
      <header className="nav nav--browse">
        <div className="nav__inner">
          <span className="nav__brand">
            <span className="nav__brand-mark" aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <path d="M4 4h10l6 6-10 10-6-6V4Z" />
                <circle cx="9" cy="9" r="1.5" />
              </svg>
            </span>
            Flyers
          </span>
          <label className="nav__search">
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
              <circle
                cx="6.5"
                cy="6.5"
                r="4.75"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="m10.2 10.2 4 4"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="sr-only">Search products</span>
            <input
              ref={searchRef}
              type="search"
              placeholder="Search products"
              value={qText}
              onChange={(e) => setQText(e.target.value)}
            />
            {!qText ? (
              <kbd className="nav__kbd" aria-hidden="true">
                /
              </kbd>
            ) : null}
          </label>
          <PlannerLink />
          <Link
            className="nav__settings"
            href={`/settings?from=${encodeURIComponent(filterKey ? `/?${filterKey}` : "/")}`}
          >
            Settings
          </Link>
          <button
            type="button"
            className="nav__filters"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
          >
            Filters
            {secondaryCount ? (
              <span className="badge">{secondaryCount}</span>
            ) : null}
          </button>
        </div>
        <div
          className={`progress${loading ? " is-on" : ""}`}
          aria-hidden="true"
        />
      </header>

      <div className="page">
        <section className="hero">
          <div className="hero-heading">
            <div className="hero-copy">
              <p className="eyebrow">Shop with perspective</p>
              <h1>This week’s flyer prices</h1>
              <p>
                {data?.meta.locations.length === 1
                  ? `Flyers for ${data.meta.locations[0].postal_code} · `
                  : state.postal
                    ? `Flyers for ${state.postal} · `
                    : "All available flyer locations · "}
                {run
                  ? `Updated ${formatDateTime(run.finished_at)}.`
                  : data
                    ? "No update has been recorded yet."
                    : " "}
              </p>
            </div>
          </div>
          {stale || problem ? (
            <p className="notice" role="status">
              {stale
                ? `This data is ${daysSince(run!.finished_at)} days old, so some deals may have ended.`
                : "The last update had problems, so some flyers may be missing or out of date."}
            </p>
          ) : null}
        </section>

        <details className="browse-reference quiet-details">
          <summary>
            Average prices for{" "}
            {REFERENCE_AREAS.find((a) => a.code === province)?.name ??
              "the flyer’s region"}
          </summary>
          <div>
            <ProvinceSelect
              value={province}
              onChange={(value) => {
                setParams({ province: value || null });
                try {
                  if (value) localStorage.setItem(PROVINCE_PREF, value);
                  else localStorage.removeItem(PROVINCE_PREF);
                } catch {
                  /* Browser storage may be unavailable. */
                }
              }}
            />
            <p>
              Choose a province for Statistics Canada price comparisons. Flyer
              stores stay the same.
            </p>
          </div>
        </details>
        <nav className="rail" aria-label="Categories">
          <button
            type="button"
            className="chip"
            aria-pressed={state.categories.length === 0}
            onClick={() => setParams({ category: null })}
          >
            All{data ? <span>{allCount.toLocaleString()}</span> : null}
          </button>
          {visibleCategories.map((c) => (
            <button
              key={c.key}
              type="button"
              className="chip"
              aria-pressed={state.categories.includes(c.key)}
              onClick={() =>
                toggleCsv(
                  "category",
                  state.categories,
                  c.key,
                  NON_FOOD.includes(c.key) && state.foodOnly
                    ? { food: "0" }
                    : {},
                )
              }
            >
              {c.label}
              <span>{(categoryCounts.get(c.key) ?? 0).toLocaleString()}</span>
            </button>
          ))}
        </nav>

        <div className="layout">
          {sheetOpen ? (
            <div
              className="scrim"
              onClick={() => setSheetOpen(false)}
              aria-hidden="true"
            />
          ) : null}
          <FiltersPanel
            ref={sheetRef}
            state={state}
            data={data}
            open={sheetOpen}
            resultLabel={
              data
                ? `Show ${data.total.toLocaleString()} ${data.total === 1 ? "item" : "items"}`
                : "Done"
            }
            onToggle={(key, current, value) => toggleCsv(key, current, value)}
            onSet={setParams}
            onClose={() => setSheetOpen(false)}
            onReset={resetAll}
            canReset={hasFilters}
          />

          <main className="results" aria-busy={loading}>
            <div className="toolbar">
              <p className="count" aria-live="polite">
                {data ? (
                  <>
                    <strong>{data.total.toLocaleString()}</strong>{" "}
                    {data.total === 1 ? "item" : "items"}
                  </>
                ) : (
                  " "
                )}
              </p>
              <label className="sort">
                <span>Sort by</span>
                <select
                  className="select"
                  value={sort}
                  onChange={(e) =>
                    setParams({
                      sort: e.target.value === "name" ? null : e.target.value,
                    })
                  }
                >
                  {SORT_OPTIONS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {sort === "unit" ? (
              <div className="unitbar">
                <div className="seg" role="group" aria-label="Unit to compare">
                  {UNIT_OPTIONS.map((u) => (
                    <button
                      key={u.key}
                      type="button"
                      aria-pressed={unit === u.key}
                      onClick={() =>
                        setParams({ unit: u.key === "per_100g" ? null : u.key })
                      }
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
                <p>
                  Only items priced in the same unit can be compared fairly.
                </p>
              </div>
            ) : null}

            {activeChips.length ? (
              <div className="active" aria-label="Active filters">
                {activeChips.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="active__chip"
                    onClick={c.remove}
                    aria-label={`Remove filter ${c.label}`}
                  >
                    {c.label}
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 10 10"
                      aria-hidden="true"
                    >
                      <path
                        d="m1.5 1.5 7 7m0-7-7 7"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ))}
                <button type="button" className="link-btn" onClick={resetAll}>
                  Reset filters
                </button>
              </div>
            ) : null}

            {refreshFailed ? (
              <p className="notice" role="status">
                Couldn’t refresh just now. Showing the last results we loaded.
              </p>
            ) : null}

            {error ? (
              <div className="state" role="alert">
                <h2>Can’t show flyer items</h2>
                <p>{error.error}</p>
                <button type="button" className="btn" onClick={retry}>
                  Retry
                </button>
                {error.hint ? <p>{error.hint}</p> : null}
              </div>
            ) : !data || restoring ? (
              <SkeletonGrid />
            ) : data.total === 0 ? (
              <div className="state">
                <h2>
                  {data.meta.totalCurrentItems === 0
                    ? "No flyer data yet"
                    : "Nothing matches these filters"}
                </h2>
                <p>
                  {data.meta.totalCurrentItems === 0
                    ? "No current flyers are available. Check again after the next update."
                    : "Try removing a filter or searching for something else."}
                </p>
                {hasFilters ? (
                  <button type="button" className="btn" onClick={resetAll}>
                    Reset filters
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                <ul className={`grid${dimmed ? " is-dimmed" : ""}`}>
                  {data.items.map((it) => (
                    <li key={it.item_id}>
                      <ItemTile
                        item={it}
                        postal={state.postal}
                        referenceProvince={province}
                        sourceGeneration={
                          data.meta.benchmarksVerified === false
                            ? ""
                            : data.meta.datasets?.statscan?.generation_id
                        }
                      />
                    </li>
                  ))}
                </ul>
                {data.items.length < data.total ? (
                  <div className="more">
                    <button
                      type="button"
                      className="btn"
                      disabled={loading}
                      onClick={() => {
                        const next = limit + PAGE;
                        setLimit(filterKey, next);
                        setMore({ key: filterKey, limit: next });
                      }}
                    >
                      Show {Math.min(PAGE, data.total - data.items.length)} more
                    </button>
                    <p>
                      Showing {data.items.length.toLocaleString()} of{" "}
                      {data.total.toLocaleString()}
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </main>
        </div>

        <footer className="foot">
          Prices, dates and images come from the flyers. Categories, freshness
          and unit prices are worked out by this app and marked when they are
          guesses.
          <p>
            Comparisons use monthly Statistics Canada averages, including sales
            and promotions. A below-average price does not guarantee exceptional
            savings. <Link href="/settings">Data sources & attribution</Link>
          </p>
        </footer>
      </div>
    </>
  );
}
