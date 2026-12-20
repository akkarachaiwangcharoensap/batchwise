"use client";
import Icon from "@/components/ui/Icon";
import Button, { ToggleButton } from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import { writeUserValue } from "@/lib/user-data/client";

import Link from "next/link";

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
import {
  archiveMonth,
  archiveWeek,
  archiveWeekLabel,
  currentFlyerWeek,
} from "@/lib/flyer-history";
import { getLimit, setLimit } from "@/lib/cache";
import { useFlyerResults } from "./useFlyerResults";
import { daysSince, formatDateTime } from "@/lib/format";
import { clearPrefs, loadPrefs, savePrefs } from "@/lib/prefs";
import FiltersPanel, { type FilterState } from "./FiltersPanel";
import ItemTile from "./ItemTile";
import CategoryIllustration from "./CategoryIllustration";
import Illustration from "./Illustration";
import StoreLogo from "./StoreLogo";
import FlyerArchive from "./FlyerArchive";
import BrowseProductSearch from "./BrowseProductSearch";
import { FROM_LIST_FLAG } from "./BackLink";

import ProvinceSelect from "./ProvinceSelect";
import {
  PROVINCE_PREF,
  referenceArea,
  REFERENCE_AREAS,
} from "@/lib/reference-geography";
const PAGE = 48;
const csv = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

function SkeletonGrid({ n = 12 }: { n?: number }) {
  return (
    <ul className="flyer-grid" aria-hidden="true">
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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  // ---- filters live in the URL (shareable); they are also remembered between visits
  const state: FilterState = {
    average:
      searchParams.get("average") === "below"
        ? "below"
        : searchParams.get("average") === "above"
          ? "above"
          : "any",
    notExpired: searchParams.get("not_expired") === "1",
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
  const past = searchParams.get("period") === "past";
  const week = past ? archiveWeek(searchParams.get("week")) : "";
  const month = past && !week ? archiveMonth(searchParams.get("month")) : "";
  const q = searchParams.get("q") ?? "";
  const sort = searchParams.get("sort") ?? (past ? "recent" : "name");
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

  // ---- data: show cached results at once, refresh behind them
  const [more, setMore] = useState<{ key: string | null; limit: number }>({
    key: null,
    limit: PAGE,
  });
  const limit =
    more.key === filterKey
      ? more.limit
      : ((typeof window !== "undefined" ? getLimit(filterKey) : null) ?? PAGE);
  const browseParams = new URLSearchParams(filterKey);
  browseParams.set("group", "week");
  const { data, error, refreshFailed, loading, dimmed, matchesQuery, retry } =
    useFlyerResults(browseParams.toString(), limit, restoring, 60_000);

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

  const activeChips: {
    id: string;
    label: string;
    category?: string;
    merchant?: string;
    remove: () => void;
  }[] = [
    ...(state.average && state.average !== "any"
      ? [
          {
            id: "average",
            label:
              state.average === "below" ? "Below average" : "Above average",
            remove: () => setParams({ average: null }),
          },
        ]
      : []),
    ...(province
      ? [
          {
            id: "reference-province",
            label: `Reference: ${REFERENCE_AREAS.find((a) => a.code === province)?.name ?? province}`,
            remove: () => {
              setParams({ province: null });
              try {
                writeUserValue(PROVINCE_PREF, null);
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
      category: c,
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
      merchant: m,
      remove: () => toggleCsv("merchant", state.merchants, m),
    })),
    ...(q && !searchParams.has("product")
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
    ...(state.notExpired
      ? [
          {
            id: "not-expired",
            label: "Not Expired",
            remove: () => setParams({ not_expired: null }),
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
  const hasFilters =
    activeChips.length > 0 ||
    searchParams.has("product") ||
    sort !== (past ? "recent" : "name") ||
    !!month;
  const resetAll = () => {
    clearPrefs();
    router.replace(
      past ? `${pathname}?period=past${week ? `&week=${week}` : ""}` : pathname,
      {
        scroll: false,
      },
    );
  };

  return (
    <>
      <div className="page">
        <div
          className={`progress${loading ? " is-on" : ""}`}
          aria-hidden="true"
        />
        <section className="hero">
          <div className="hero-heading">
            <div className="hero-copy">
              <p className="eyebrow">Canadian grocery flyers</p>
              <h1>{past ? "Flyer history" : "This week’s flyer prices"}</h1>
              <p className="hero-intro">
                {past
                  ? "Look back at stored offers to put today’s prices in context."
                  : "Compare unit prices. Plan your shop."}
              </p>
              <p>
                {data?.meta.locations.length === 1
                  ? `Flyers for ${data.meta.locations[0].postal_code} · `
                  : state.postal
                    ? `Flyers for ${state.postal} · `
                    : "All available flyer locations · "}
                {run
                  ? `Updated ${formatDateTime(run.finished_at)}`
                  : data
                    ? "No update has been recorded yet."
                    : " "}
              </p>
              <Link
                className="location-link"
                href={`/data?from=${encodeURIComponent("/?" + filterKey)}#update`}
              >
                Update flyers or change location
              </Link>
            </div>
            <Link className="btn btn--primary hero-action" href="/plan">
              <Icon name="bookmark" />
              Open watchlist
            </Link>
          </div>
          {!past && (stale || problem) ? (
            <p className="notice" role="status">
              {stale
                ? `This data is ${daysSince(run!.finished_at)} days old, so some deals may have ended.`
                : "The last update had problems, so some flyers may be missing or out of date."}
            </p>
          ) : null}
        </section>

        <div className="flyer-period-bar">
          <div className="seg" role="group" aria-label="Flyer period">
            <ToggleButton
              type="button"
              aria-pressed={!past}
              onClick={() =>
                setParams({
                  period: null,
                  month: null,
                  week: null,
                  limit: null,
                  offset: null,
                })
              }
            >
              Current flyers
            </ToggleButton>
            <ToggleButton
              type="button"
              aria-pressed={past}
              onClick={() =>
                setParams({ period: "past", limit: null, offset: null })
              }
            >
              Previous flyers
            </ToggleButton>
          </div>
        </div>
        {past ? (
          <p className="archive-notice">
            These offers have ended. Prices are shown for reference.
          </p>
        ) : (
          <p className="flyer-week-note">
            {archiveWeekLabel(data?.meta.currentWeek ?? currentFlyerWeek())} ·
            Eastern time. Offers overlapping this week; check each offer’s
            dates. Missing a new flyer? Open Flyers &amp; analysis to refresh.
          </p>
        )}

        {past ? (
          <FlyerArchive
            weeks={data?.meta.pastWeeks ?? []}
            week={week}
            month={month}
            months={data?.meta.pastMonths ?? []}
            query={filterKey}
            loading={loading}
            onWeek={(value) =>
              setParams({
                week: value || null,
                month: null,
                offset: null,
                limit: null,
              })
            }
            onMonth={(value) =>
              setParams({
                month: value || null,
                week: null,
                offset: null,
                limit: null,
              })
            }
          />
        ) : null}

        <BrowseProductSearch
          query={filterKey}
          data={data}
          countStatus={
            error || refreshFailed
              ? "unavailable"
              : restoring || loading || !matchesQuery
                ? "loading"
                : "ready"
          }
          // Browse is client-fetched. Next's History integration updates search
          // params without an unnecessary server navigation for every tag edit.
          onQuery={(params) => {
            const next = params.toString();
            if (searchParams.has("product") || params.has("product")) {
              setLimit(next, PAGE);
              setMore({ key: next, limit: PAGE });
            }
            window.history.replaceState(null, "", `${pathname}?${next}`);
          }}
          onReviewFilters={() => {
            if (window.matchMedia("(max-width: 899px)").matches)
              setSheetOpen(true);
            else sheetRef.current?.focus();
          }}
          onSelect={(item) => {
            const params = new URLSearchParams();
            if (state.postal) params.set("postal", state.postal);
            if (province) params.set("province", province);
            try {
              sessionStorage.setItem(FROM_LIST_FLAG, "1");
            } catch {
              /* Browser back still works when storage is unavailable. */
            }
            router.push(
              `/item/${item.item_id}${params.size ? `?${params}` : ""}`,
            );
          }}
        />

        <details className="browse-reference quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>
              Average prices for{" "}
              {REFERENCE_AREAS.find((a) => a.code === province)?.name ??
                "the flyer’s region"}
            </DisclosureTitle>
          </summary>
          <div>
            <ProvinceSelect
              value={province}
              onChange={(value) => {
                setParams({ province: value || null });
                try {
                  if (value) writeUserValue(PROVINCE_PREF, value);
                  else writeUserValue(PROVINCE_PREF, null);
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
          <ToggleButton
            type="button"
            className="chip"
            aria-pressed={state.categories.length === 0}
            onClick={() => setParams({ category: null })}
          >
            <CategoryIllustration category="all" loading="eager" />
            All{data ? <span>{allCount.toLocaleString()}</span> : null}
          </ToggleButton>
          {visibleCategories.map((c) => (
            <ToggleButton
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
              <CategoryIllustration category={c.key} />
              {c.label}
              <span>{(categoryCounts.get(c.key) ?? 0).toLocaleString()}</span>
            </ToggleButton>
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
              <button
                type="button"
                className="nav__filters"
                onClick={() => setSheetOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                aria-controls="browse-filters"
              >
                Filters
                {secondaryCount ? (
                  <span className="badge">{secondaryCount}</span>
                ) : null}
              </button>
              <p className="count" aria-live="polite">
                {searchParams.has("product") && !matchesQuery ? (
                  "Searching…"
                ) : data ? (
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
                    <ToggleButton
                      key={u.key}
                      type="button"
                      aria-pressed={unit === u.key}
                      onClick={() =>
                        setParams({ unit: u.key === "per_100g" ? null : u.key })
                      }
                    >
                      {u.label}
                    </ToggleButton>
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
                    {c.category && (
                      <CategoryIllustration category={c.category} />
                    )}
                    {c.merchant && (
                      <StoreLogo
                        name={c.merchant}
                        src={
                          data?.facets.merchants.find(
                            (store) => store.value === c.merchant,
                          )?.logoUrl
                        }
                      />
                    )}
                    {c.label}
                    <Icon name="close" />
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

            {error?.code === "flyer_data_missing" ? (
              <div className="state state--illustrated">
                <Illustration name="flyers" loading="eager" />
                <h2>Fetch your first flyers</h2>
                <p>
                  Choose your postal code, stores and flyers to download nearby
                  offers. Your flyers will appear here when the fetch finishes.
                </p>
                <Link
                  className="btn btn--primary"
                  href={`/data?from=${encodeURIComponent("/" + (filterKey ? "?" + filterKey : ""))}#update`}
                >
                  Fetch flyers
                </Link>
              </div>
            ) : error ? (
              <div className="state" role="alert">
                <h2>Can’t show flyer items</h2>
                <p>{error.error}</p>
                <Button type="button" onClick={retry}>
                  Retry
                </Button>
                {error.hint ? <p>{error.hint}</p> : null}
              </div>
            ) : !data ||
              restoring ||
              (searchParams.has("product") && !matchesQuery) ||
              (data.meta.period ?? "current") !== (past ? "past" : "current") ||
              (past && (data.meta.selectedWeek ?? "") !== week) ? (
              <SkeletonGrid />
            ) : data.total === 0 ? (
              <div className="state state--illustrated">
                <Illustration
                  name={data.meta.totalPeriodItems === 0 ? "flyers" : "search"}
                  loading="eager"
                />
                <h2>
                  {past && data.meta.totalPeriodItems === 0
                    ? "No previous flyers saved yet"
                    : !past && data.meta.totalPeriodItems === 0
                      ? "No flyer data yet"
                      : "Nothing matches these filters"}
                </h2>
                <p>
                  {past && data.meta.totalPeriodItems === 0
                    ? "Flyers will appear here after their offers end, as long as their data is retained."
                    : !past && data.meta.totalPeriodItems === 0
                      ? "Fetch nearby flyers to see this week’s offers. Choose your postal code, stores and flyers before downloading."
                      : past
                        ? "Try another week, remove a filter or search for something else."
                        : "Try removing a filter or searching for something else."}
                </p>
                {!past && data.meta.totalPeriodItems === 0 ? (
                  <Link
                    className="btn btn--primary"
                    href={`/data?from=${encodeURIComponent("/?" + filterKey)}#update`}
                  >
                    Update flyers
                  </Link>
                ) : hasFilters ? (
                  <Button type="button" onClick={resetAll}>
                    Reset filters
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <ul className={`flyer-grid${dimmed ? " is-dimmed" : ""}`}>
                  {data.items.map((it) => (
                    <li key={it.item_id}>
                      <ItemTile
                        item={it}
                        archived={data.meta.period === "past"}
                        showDates={!past}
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
                    <Button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        const next = limit + PAGE;
                        setLimit(filterKey, next);
                        setMore({ key: filterKey, limit: next });
                      }}
                    >
                      Show {Math.min(PAGE, data.total - data.items.length)} more
                    </Button>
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
          <p className="foot__brand">Batchwise · Plan your grocery spending.</p>
          Prices, dates and images come from the flyers. Categories, freshness
          and unit prices are worked out by this app and marked when they are
          guesses.
          <p>
            Comparisons use monthly Statistics Canada averages, including sales
            and promotions. A below-average price does not guarantee exceptional
            savings.{" "}
            <Link href="/data#sources">Data sources & attribution</Link>
          </p>
        </footer>
      </div>
    </>
  );
}
