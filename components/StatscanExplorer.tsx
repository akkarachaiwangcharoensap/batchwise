"use client";

import PageHeader from "./ui/PageHeader";
import Button from "./ui/Button";
import Icon from "./ui/Icon";
import CategoryIllustration from "./CategoryIllustration";
import Illustration from "./Illustration";
import { CATEGORIES } from "@/lib/categories";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { readUserValue } from "@/lib/user-data/client";
import {
  PROVINCE_PREF,
  isReferenceMonth,
  referenceMonth,
} from "@/lib/reference-geography";
import { formatDateTime } from "@/lib/format";
import {
  displayedPrice,
  massDisplayBasis,
  seriesBasis,
} from "@/lib/benchmark-display";
import { observationFlags, usableObservation } from "@/lib/statscan-display";
import type { StatscanCatalog, StatscanSeries } from "@/lib/statscan-types";
import ReferenceTrend from "./ReferenceTrend";
import DisclosureTitle from "./DisclosureTitle";

import StatscanShoppingList, {
  useStatscanSelection,
} from "./StatscanShoppingList";

const PAGE = 25;
async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  const body = await response.json();
  if (!response.ok)
    throw new Error(body.error || "Prices could not be loaded. Please retry.");
  return body as T;
}

export default function StatscanExplorer() {
  const selection = useStatscanSelection();
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const requestedCategory = params.get("category");
  const category =
    CATEGORIES.find(({ key }) => key === requestedCategory)?.key ?? "";
  const product = params.get("product") ?? "";
  const requestedGeo = params.get("geography");
  const requestedMonth = params.get("month");
  const month = isReferenceMonth(requestedMonth) ? requestedMonth : null;
  const offset = params.get("offset") ?? "0";
  const yearText = params.get("year");
  const year = yearText && /^\d{4}$/.test(yearText) ? Number(yearText) : null;
  const [catalogState, setCatalog] = useState<{
    key: string;
    data: StatscanCatalog;
    revision: number;
  } | null>(null);
  const [seriesState, setSeries] = useState<{
    key: string;
    data: StatscanSeries;
  } | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [seriesError, setSeriesError] = useState("");
  const [revision, setRevision] = useState(0);
  const [unitChoice, setUnitChoice] = useState<{
    key: string;
    value: "series" | "kg" | "lb";
  }>({ key: "", value: "series" });
  const [preferredArea] = useState(() => readUserValue(PROVINCE_PREF) ?? "CA");
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  const catalogKey = JSON.stringify([q, category, offset, revision]);
  const catalog = catalogState?.key === catalogKey ? catalogState.data : null;
  useEffect(() => {
    const ac = new AbortController();
    setCatalogError("");
    const search = new URLSearchParams({
      q,
      limit: String(PAGE),
      offset,
      labels: "1",
    });
    if (category) search.set("category", category);
    readJson<StatscanCatalog>(`/api/statscan/products?${search}`, ac.signal)
      .then((data) => {
        if (!ac.signal.aborted) setCatalog({ key: catalogKey, data, revision });
      })
      .catch((error) => {
        if (!ac.signal.aborted) setCatalogError(error.message);
      });
    return () => ac.abort();
  }, [q, category, offset, catalogKey, revision]);
  const sourceCatalog = catalogState?.data;
  const geography =
    requestedGeo ??
    sourceCatalog?.geographies.find(
      (g) => g.kind !== "city" && g.province_code === preferredArea,
    )?.geography_id ??
    sourceCatalog?.geographies.find((g) => g.kind === "country")?.geography_id;
  const generation =
    catalogState?.revision === revision
      ? sourceCatalog?.source.generation
      : undefined;
  const seriesKey = JSON.stringify([product, geography, generation, revision]);
  const unitKey = `${product}:${geography}`;
  const unit = unitChoice.key === unitKey ? unitChoice.value : "series";
  const setUnit = (value: "series" | "kg" | "lb") =>
    setUnitChoice({ key: unitKey, value });
  const series = seriesState?.key === seriesKey ? seriesState.data : null;
  useEffect(() => {
    setSeriesError("");
    if (!product || !geography || !generation) return;
    const ac = new AbortController();
    readJson<StatscanSeries>(
      `/api/statscan/products/${encodeURIComponent(product)}?${new URLSearchParams({ geography })}`,
      ac.signal,
    )
      .then((data) => {
        if (ac.signal.aborted) return;
        if (data.source.generation !== generation) {
          setSeriesError(
            "The source changed while loading. Retry to load the current prices.",
          );
          return;
        }
        setSeries({ key: seriesKey, data });
      })
      .catch((error) => {
        if (!ac.signal.aborted) setSeriesError(error.message);
      });
    return () => ac.abort();
  }, [product, geography, seriesKey, generation]);
  function href(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    // Make the effective default explicit when sharing or following a result.
    if (!next.has("geography") && geography) next.set("geography", geography);
    return `/trends${next.size ? `?${next}` : ""}`;
  }
  function navigate(changes: Record<string, string | null>) {
    router.push(href(changes), { scroll: false });
  }
  return (
    <main className="trends-page">
      <PageHeader
        title="Price trends"
        description="Look up monthly retail averages by product and region."
        icon="trends"
        eyebrow="Statistics Canada"
      />
      <div className="trends-toolbar">
        <div className="trends-region-controls">
          {sourceCatalog && (
            <label className="trends-geography">
              <span>
                <Icon name="location" /> Region
              </span>
              <select
                className="select"
                aria-label="Price geography"
                value={geography ?? ""}
                onChange={(event) => {
                  setUnit("series");
                  navigate({ geography: event.target.value, year: null });
                }}
              >
                {requestedGeo &&
                  !sourceCatalog.geographies.some(
                    (g) => g.geography_id === requestedGeo,
                  ) && (
                    <option value={requestedGeo}>Unavailable geography</option>
                  )}
                {!sourceCatalog.geographies.length && (
                  <option value="">No geographies loaded</option>
                )}
                {sourceCatalog.geographies.map((g) => (
                  <option key={g.geography_id} value={g.geography_id}>
                    {g.original_label}
                    {g.kind === "city" ? " (city)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {sourceCatalog && (
            <label className="trends-geography trends-month">
              <span>
                <Icon name="calendar" /> Month
              </span>
              <select
                className="select"
                aria-label="Reference month"
                value={month ?? ""}
                onChange={(event) =>
                  navigate({ month: event.target.value || null, year: null })
                }
              >
                <option value="">Latest available</option>
                {month && !sourceCatalog.referenceMonths?.includes(month) && (
                  <option value={month}>
                    {referenceMonth(month)} (unavailable)
                  </option>
                )}
                {sourceCatalog.referenceMonths?.map((period) => (
                  <option key={period} value={period}>
                    {referenceMonth(period)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {sourceCatalog && (
            <Button
              type="button"
              icon="refresh"
              onClick={reload}
              disabled={!catalog && !catalogError}
            >
              Reload prices
            </Button>
          )}
        </div>
        <a
          className="btn btn--primary trends-review-link"
          href="#shopping-references"
        >
          <Icon name="bookmark" />
          Review list{" "}
          <span aria-label={`${selection.ids.length} selected`}>
            {selection.ids.length}
          </span>
        </a>
      </div>
      {(selection.error || selection.message) && (
        <p role="alert">{selection.error || selection.message}</p>
      )}
      <div className="trends-workspace">
        <section
          className="trends-catalog"
          aria-labelledby="trends-search-title"
        >
          <h2 id="trends-search-title">Find a product</h2>
          <form
            role="search"
            aria-label="Search Statistics Canada"
            onSubmit={(event) => {
              event.preventDefault();
              const value =
                new FormData(event.currentTarget).get("q")?.toString().trim() ??
                "";
              navigate({ q: value, offset: null });
            }}
          >
            <label className="sr-only" htmlFor="statscan-search">
              Search Statistics Canada products
            </label>
            <div className="trends-search-row">
              <input
                key={q}
                id="statscan-search"
                type="search"
                name="q"
                defaultValue={q}
                maxLength={100}
                placeholder="Search products"
              />
              <Button type="submit" variant="primary">
                Search
              </Button>
            </div>
            <div className="trends-filters">
              {sourceCatalog && (
                <label className="trends-category">
                  <Icon name="filter" />
                  <select
                    className="select"
                    aria-label="Product category"
                    value={category}
                    onChange={(event) =>
                      navigate({
                        category: event.target.value || null,
                        offset: null,
                      })
                    }
                  >
                    <option value="">All categories</option>
                    {category &&
                      !sourceCatalog.categories?.includes(category) && (
                        <option value={category}>Unavailable category</option>
                      )}
                    {CATEGORIES.filter(({ key }) =>
                      sourceCatalog.categories?.includes(key),
                    ).map(({ key, label }) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {q && (
                <Link
                  className="link-btn"
                  href={href({ q: null, offset: null })}
                  scroll={false}
                >
                  Clear search
                </Link>
              )}
            </div>
          </form>
          {catalogError ? (
            <div className="notice" role="alert">
              <p>{catalogError}</p>
              <div className="actions">
                <Button type="button" onClick={reload}>
                  Retry product search
                </Button>
                <Link className="btn" href="/data#sources">
                  Flyers &amp; analysis
                </Link>
              </div>
            </div>
          ) : !catalog ? (
            <p role="status" className="trends-loading">
              Loading products…
            </p>
          ) : (
            <>
              <p role="status" className="trends-count">
                {catalog.total} product{catalog.total === 1 ? "" : "s"}
              </p>
              {catalog.products.length ? (
                <ul className="trends-products">
                  {catalog.products.map((item) => (
                    <li
                      key={item.product_id}
                      data-saved={selection.ids.includes(item.product_id)}
                    >
                      <label className="trends-product-check">
                        <input
                          type="checkbox"
                          checked={selection.ids.includes(item.product_id)}
                          disabled={!selection.editable}
                          onChange={() => selection.toggle(item.product_id)}
                          aria-label={`Add ${item.original_label} to shopping references`}
                        />
                      </label>
                      <Link
                        href={href({ product: item.product_id, year: null })}
                        scroll={false}
                        aria-current={
                          product === item.product_id ? "true" : undefined
                        }
                      >
                        <CategoryIllustration category={item.category} />
                        <span>{item.original_label}</span>
                        <Icon name="chevronRight" size="sm" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="notice">
                  {q || category
                    ? "No products match this search."
                    : "No products available."}
                </p>
              )}
              {catalog.source.observations === 0 && (
                <p>
                  <Link className="btn" href="/data#sources">
                    Load monthly averages
                  </Link>
                </p>
              )}
              {(catalog.total > PAGE || catalog.offset > 0) && (
                <nav
                  className="trends-pagination"
                  aria-label="Product result pages"
                >
                  <span>
                    {catalog.total
                      ? `${Math.min(catalog.offset + 1, catalog.total)}–${Math.min(catalog.offset + PAGE, catalog.total)} of ${catalog.total}`
                      : "0 results"}
                  </span>
                  <div>
                    {catalog.offset > 0 ? (
                      <Link
                        className="btn"
                        href={href({
                          offset: String(Math.max(0, catalog.offset - PAGE)),
                        })}
                        scroll={false}
                      >
                        Previous
                      </Link>
                    ) : (
                      <Button icon="chevronLeft" type="button" disabled>
                        Previous
                      </Button>
                    )}
                    {catalog.offset + PAGE < catalog.total ? (
                      <Link
                        className="btn"
                        href={href({ offset: String(catalog.offset + PAGE) })}
                        scroll={false}
                      >
                        Next
                      </Link>
                    ) : (
                      <Button icon="chevronRight" type="button" disabled>
                        Next
                      </Button>
                    )}
                  </div>
                </nav>
              )}
            </>
          )}
        </section>
        <section
          className="trends-detail"
          aria-label="Selected product prices"
          aria-busy={!!product && !series && !seriesError && !catalogError}
        >
          {!product ? (
            <div className="trends-placeholder">
              <Illustration name="compare" loading="eager" />
              <div>
                <h2>See how prices change</h2>
                <p>Open a product for its monthly history.</p>
              </div>
            </div>
          ) : seriesError ? (
            <div className="notice" role="alert">
              <p>{seriesError}</p>
              <Button type="button" onClick={reload}>
                Retry price history
              </Button>
            </div>
          ) : series ? (
            <SeriesDetail
              key={`${product}:${geography}`}
              series={series}
              unit={unit}
              setUnit={setUnit}
              month={month}
              year={year ?? (month ? Number(month.slice(0, 4)) : null)}
              onYearChange={(value) => navigate({ year: String(value) })}
            />
          ) : (
            <p role="status" className="trends-loading">
              {catalogError
                ? "Price history is unavailable until the source loads."
                : catalog && !geography
                  ? "No geography has retained observations. Load monthly averages in Flyers & analysis."
                  : "Loading price history…"}
            </p>
          )}
        </section>
      </div>
      <StatscanShoppingList
        ids={selection.ids}
        geography={geography}
        month={month}
        generation={generation}
        productLabels={sourceCatalog?.productLabels}
        catalogProducts={sourceCatalog?.products}
        revision={revision}
        onRemove={selection.toggle}
        onReload={reload}
        editable={selection.editable}
      />
      <section className="trends-context" aria-label="About these prices">
        <p>Monthly averages include sales and promotions.</p>
        <p className="fineprint">
          Adapted from Statistics Canada,{" "}
          <em>Monthly average retail prices for selected products</em>
          {catalog?.source.latestMonth
            ? `, through ${referenceMonth(catalog.source.latestMonth)}`
            : ""}
          . This does not constitute an endorsement by Statistics Canada of this
          product.
        </p>
        <p className="trends-source-links">
          <a href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501">
            Source table 18-10-0245-01
          </a>
          <a href="https://www.statcan.gc.ca/en/terms-conditions/open-licence">
            Statistics Canada Open Licence
          </a>
        </p>
        {sourceCatalog && (
          <details className="quiet-details">
            <summary className="disclosure-trigger">
              <DisclosureTitle>Source coverage &amp; import</DisclosureTitle>
            </summary>
            <p>
              {sourceCatalog.source.observations.toLocaleString()} retained
              observations
              {sourceCatalog.source.firstMonth &&
              sourceCatalog.source.latestMonth
                ? ` · ${referenceMonth(sourceCatalog.source.firstMonth)}–${referenceMonth(sourceCatalog.source.latestMonth)}`
                : ""}
              .
            </p>
            <p>
              Source release:{" "}
              {sourceCatalog.source.releaseDate ?? "Not recorded"}. Imported:{" "}
              {sourceCatalog.source.importedAt
                ? formatDateTime(sourceCatalog.source.importedAt)
                : "Not recorded"}
              .
            </p>
            <p>
              Manage imports in{" "}
              <Link href="/data#sources">Flyers &amp; analysis</Link>.
            </p>
          </details>
        )}
      </section>
    </main>
  );
}

function SeriesDetail({
  series,
  unit,
  setUnit,
  month,
  year,
  onYearChange,
}: {
  series: StatscanSeries;
  unit: "series" | "kg" | "lb";
  setUnit: (unit: "series" | "kg" | "lb") => void;
  month: string | null;
  year: number | null;
  onYearChange: (year: number) => void;
}) {
  const { product, geography, source } = series;
  const observation = month
    ? series.history.find((row) => row.month === month)
    : series.latest;
  const price =
    observation && usableObservation(observation) ? observation : null;
  const flags = observation ? observationFlags(observation) : "";
  const nativeBasis = seriesBasis(
    product.canonical_unit,
    product.unit_quantity,
    product.source_unit,
  );
  const mass = product.canonical_unit === "per_100g";
  const basis = massDisplayBasis(unit, product.canonical_unit, nativeBasis);
  const history = series.history.map((row) => ({
    month: row.month,
    value: usableObservation(row) ? row.canonical_price : null,
    flags: observationFlags(row),
    sourceValue: row.value,
    reason: usableObservation(row)
      ? undefined
      : row.reason || "No usable published price",
  }));
  // Keep months through the dataset's latest reference period visible even if this series ended earlier.
  if (
    history.length &&
    source.latestMonth &&
    !history.some((p) => p.month === source.latestMonth)
  )
    history.push({
      month: source.latestMonth,
      value: null,
      flags: "",
      sourceValue: null,
      reason: "No published price",
    });
  return (
    <>
      <div className="trends-series-heading">
        <h2>{product.original_label}</h2>
        <p>
          {geography.original_label}
          {geography.kind === "city" ? " · City series" : ""} · Canadian dollars
        </p>
      </div>
      <div className="trends-latest">
        <span>
          {month ? referenceMonth(month) : "Latest available average"}
        </span>
        <strong>
          {price
            ? displayedPrice(price.canonical_price, basis)
            : "No usable price"}
        </strong>
        {!month && price && <span>{referenceMonth(price.month)}</span>}
        {flags && <p className="notice">Source flag: {flags}</p>}
      </div>
      {!month && price && price.month !== source.latestMonth && (
        <p className="notice">
          <Icon name="calendar" /> Older reference. No usable price for{" "}
          {referenceMonth(source.latestMonth)}.
        </p>
      )}
      {mass && (
        <div
          className="trends-unit-controls"
          role="group"
          aria-label="Price display unit"
        >
          {(["series", "kg", "lb"] as const).map((value) => (
            <Button
              key={value}
              type="button"
              aria-pressed={unit === value}
              onClick={() => setUnit(value)}
            >
              {value === "series" ? "Published size" : `per ${value}`}
            </Button>
          ))}
        </div>
      )}
      <p className="fineprint">
        {unit === "series"
          ? "Chart uses the published size."
          : "Unit conversion calculated."}
      </p>
      {product.canonical_unit ? (
        <ReferenceTrend
          key={`${year ?? "latest"}:${month ?? ""}`}
          pinnedMonth={month}
          history={history}
          basis={basis}
          flyerPrice={null}
          year={year}
          onYearChange={onYearChange}
          publishedThrough={source.latestMonth}
        />
      ) : (
        <div className="notice">
          <p>
            The source unit cannot be converted safely. Published source values
            remain available below.
          </p>
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Source value (CAD)</th>
                <th>Source flag</th>
              </tr>
            </thead>
            <tbody>
              {series.history.map((row) => (
                <tr key={row.month}>
                  <td>{referenceMonth(row.month)}</td>
                  <td>
                    {row.value == null
                      ? "Not published"
                      : `$${row.value.toFixed(2)}`}
                  </td>
                  <td>{observationFlags(row) || "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="quiet-details trends-series-notes">
        <summary className="disclosure-trigger">
          <DisclosureTitle>Series notes &amp; source values</DisclosureTitle>
        </summary>
        <p>
          Source: Statistics Canada,{" "}
          <em>Monthly average retail prices for selected products</em>,
          reference dates shown. Reproduced and distributed on an “as is” basis
          with the permission of Statistics Canada.
        </p>
        <p>
          {product.member_notes || "No additional product notes were recorded."}
        </p>
        <p>
          Quality flags describe source observations. They are not a
          product-match confidence rating. Missing or unusable values leave
          gaps; this view does not substitute another region.
        </p>
        <p>
          Product member: {product.product_id}. Geography member:{" "}
          {geography.geography_id}.{" "}
          {observation ? `Series vector: ${observation.vector}.` : ""}
        </p>
      </details>
    </>
  );
}
