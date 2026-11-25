"use client";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";
import InfoTip from "./InfoTip";
import StoreLogo from "./StoreLogo";
import StorageIllustration from "./StorageIllustration";
import Icon from "./ui/Icon";

import { forwardRef, useState } from "react";
import { STORAGE_OPTIONS, COMPARISON_LABELS } from "@/lib/categories";
import type { ItemsResponse } from "@/lib/types";

export interface FilterState {
  average?: "any" | "below" | "above";
  notExpired: boolean;
  benchmarkOnly: boolean;
  comparisons: string[];
  benchmarkHigh: boolean;
  categories: string[];
  storage: string[];
  merchants: string[];
  postal: string;
  foodOnly: boolean;
  confidentOnly: boolean;
  strict: boolean;
}

interface Props {
  state: FilterState;
  data: ItemsResponse | null;
  open: boolean;
  resultLabel: string;
  onToggle: (
    key: "storage" | "merchant",
    current: string[],
    value: string,
  ) => void;
  onSet: (patch: Record<string, string | null>) => void;
  onClose: () => void;
  onReset: () => void;
  canReset: boolean;
}

function FilterCheckbox({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="filter-switch">
      <label className="switch-row">
        <span className="switch-row__text">{label}</span>
        <input
          type="checkbox"
          className="switch"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
      </label>
      {hint && <InfoTip label={`About ${label.toLowerCase()}`}>{hint}</InfoTip>}
    </div>
  );
}

/** Secondary filters. A sidebar on wide screens; a bottom sheet on phones. */
const FiltersPanel = forwardRef<HTMLElement, Props>(function FiltersPanel(
  {
    state,
    data,
    open,
    resultLabel,
    onToggle,
    onSet,
    onClose,
    onReset,
    canReset,
  },
  ref,
) {
  const storageCounts = new Map(
    data?.facets.storage.map((f) => [f.value, f.count]),
  );
  const merchants = data?.facets.merchants ?? [];
  const [storeSearch, setStoreSearch] = useState("");
  const visibleMerchants = merchants.filter(
    (m) =>
      state.merchants.includes(m.value) ||
      m.value.toLowerCase().includes(storeSearch.trim().toLowerCase()),
  );
  const extraMerchants = state.merchants.filter(
    (m) => !merchants.some((f) => f.value === m),
  );

  return (
    <aside
      ref={ref}
      className={`side${open ? " is-open" : ""}`}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
      aria-label="Filters"
      tabIndex={-1}
    >
      <div className="side__head">
        <h2>
          <Icon name="filter" /> Filters
        </h2>
        <button
          type="button"
          className="link-btn"
          onClick={onReset}
          disabled={!canReset}
        >
          Reset filters
        </button>
        <button
          type="button"
          className="icon-button side__close"
          aria-label="Close filters"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>

      <section className="group">
        <div className="filter-section-heading">
          <h3>Stores</h3>
          {state.merchants.length > 0 && (
            <span className="filter-selection-count">
              {state.merchants.length} selected
            </span>
          )}
        </div>
        <label className="store-search">
          <span className="sr-only">Find a store</span>
          <input
            type="search"
            placeholder="Find a store"
            value={storeSearch}
            onChange={(e) => setStoreSearch(e.target.value)}
          />
        </label>
        <div className="pills store-options">
          {!data
            ? [0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="pill pill--skeleton skeleton"
                  aria-hidden="true"
                />
              ))
            : null}
          {visibleMerchants.map((m) => (
            <button
              key={m.value}
              type="button"
              className="pill"
              aria-pressed={state.merchants.includes(m.value)}
              onClick={() => onToggle("merchant", state.merchants, m.value)}
            >
              <StoreLogo name={m.value} src={m.logoUrl} />
              <span className="filter-option-name">{m.value}</span>
              <span className="filter-option-count">
                {m.count.toLocaleString()}
              </span>
              <span className="filter-option-check" aria-hidden="true">
                {state.merchants.includes(m.value) && (
                  <Icon name="check" size="sm" />
                )}
              </span>
            </button>
          ))}
          {extraMerchants.map((m) => (
            <button
              key={m}
              type="button"
              className="pill"
              aria-pressed
              onClick={() => onToggle("merchant", state.merchants, m)}
            >
              <StoreLogo name={m} />
              <span className="filter-option-name">{m}</span>
              <span className="filter-option-count">0</span>
              <span className="filter-option-check" aria-hidden="true">
                <Icon name="check" size="sm" />
              </span>
            </button>
          ))}
          {data && !visibleMerchants.length && !extraMerchants.length ? (
            <p className="fineprint">No stores match. Try another name.</p>
          ) : null}
        </div>
      </section>

      <section className="group">
        <div className="filter-section-heading">
          <h3>Freshness</h3>
          <InfoTip label="About freshness filters">
            Labels use flyer text or an estimate. Choose “Freshness stated in
            the flyer” below to hide estimates.
          </InfoTip>
        </div>
        <div className="pills freshness-options">
          {STORAGE_OPTIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              className="pill"
              aria-pressed={state.storage.includes(o.key)}
              onClick={() => onToggle("storage", state.storage, o.key)}
            >
              <StorageIllustration storage={o.key} />
              <span className="filter-option-name">{o.label}</span>
              {data ? (
                <span className="filter-option-count">
                  {(storageCounts.get(o.key) ?? 0).toLocaleString()}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </section>

      {data && data.meta.locations.length > 1 ? (
        <section className="group">
          <h3>Location</h3>
          <select
            className="select"
            aria-label="Location"
            value={state.postal}
            onChange={(e) => onSet({ postal: e.target.value || null })}
          >
            <option value="">All locations</option>
            {data.meta.locations.map((l) => (
              <option key={l.postal_code} value={l.postal_code}>
                {l.postal_code}
              </option>
            ))}
          </select>
        </section>
      ) : null}

      <section className="group">
        <div className="filter-section-heading">
          <label htmlFor="browse-average-filter">
            <Icon name="trends" /> Price vs average
          </label>
          <InfoTip label="About price vs average">
            Compares with the active Statistics Canada or custom reference.
            “Any” also includes offers with no comparable price.
          </InfoTip>
        </div>
        <div className="average-filter">
          <select
            id="browse-average-filter"
            className="select"
            aria-label="Price vs average"
            value={state.average ?? "any"}
            onChange={(event) =>
              onSet({
                average:
                  event.target.value === "any" ? null : event.target.value,
                comparison: null,
                benchmark_confidence: null,
              })
            }
          >
            <option value="any">Any</option>
            <option value="below">Below average</option>
            <option value="above">Above average</option>
          </select>
        </div>
      </section>
      <details
        className="group quiet-details"
        open={
          state.benchmarkOnly ||
          state.comparisons.length > 0 ||
          !state.benchmarkHigh
        }
      >
        <summary className="disclosure-trigger">
          <DisclosureTitle>Price comparisons</DisclosureTitle>
        </summary>
        <FilterCheckbox
          label="Has a reference"
          checked={state.benchmarkOnly}
          onChange={(v) =>
            onSet({
              benchmark: v ? "1" : null,
              ...(v
                ? {
                    comparison:
                      state.comparisons
                        .filter((c) => c !== "no_benchmark")
                        .join(",") || null,
                  }
                : {}),
            })
          }
        />
        <div className="pills">
          {Object.entries(COMPARISON_LABELS).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className="pill"
              aria-pressed={state.comparisons.includes(key)}
              onClick={() =>
                onSet({
                  ...(key === "no_benchmark" && !state.comparisons.includes(key)
                    ? { benchmark: null }
                    : {}),
                  comparison:
                    (state.comparisons.includes(key)
                      ? state.comparisons.filter((v) => v !== key)
                      : [...state.comparisons, key]
                    ).join(",") || null,
                })
              }
            >
              <span
                className="comparison-filter-cue"
                data-comparison={key}
                aria-hidden="true"
              >
                {key === "below_benchmark"
                  ? "↘"
                  : key === "above_benchmark"
                    ? "↗"
                    : key === "near_benchmark"
                      ? "≈"
                      : "—"}
              </span>
              {label}
              <span>
                {data?.facets.comparison
                  ?.find((v) => v.value === key)
                  ?.count.toLocaleString() ?? "0"}
              </span>
            </button>
          ))}
        </div>
        <FilterCheckbox
          label="Reliable comparisons only"
          hint="For comparison filters and sorting: hides uncertain matches, prices with conditions, and older references."
          checked={state.benchmarkHigh}
          onChange={(v) => onSet({ benchmark_confidence: v ? null : "all" })}
        />
      </details>

      <section className="group">
        <h3>Show only</h3>
        <FilterCheckbox
          label="Not Expired"
          hint="The stated end date has not passed. Includes upcoming offers; hides unknown end dates."
          checked={state.notExpired}
          onChange={(v) => onSet({ not_expired: v ? "1" : null })}
        />
        <FilterCheckbox
          label="Groceries"
          hint="Hides recognized non-food items. Keeps unclassified offers."
          checked={state.foodOnly}
          onChange={(v) => onSet({ food: v ? null : "0" })}
        />
        <details className="quiet-details">
          <summary className="disclosure-trigger">
            <DisclosureTitle>Label accuracy options</DisclosureTitle>
          </summary>
          <FilterCheckbox
            label="Confident categories"
            hint="Hides items we weren’t sure how to categorize"
            checked={state.confidentOnly}
            onChange={(v) => onSet({ confident: v ? "1" : null })}
          />
          <FilterCheckbox
            label="Freshness stated in the flyer"
            hint="Keeps only freshness labels explicitly stated in the flyer."
            checked={state.strict}
            onChange={(v) => onSet({ strict: v ? "1" : null })}
          />
        </details>
      </section>

      <p className="legend">
        <span className="filter-guess-sample" aria-hidden="true">
          Aa
        </span>{" "}
        Dashed labels are estimates.
      </p>

      <div className="side__foot">
        <Button
          type="button"
          variant="primary"
          className="btn--block"
          onClick={onClose}
        >
          {resultLabel}
        </Button>
      </div>
    </aside>
  );
});

export default FiltersPanel;
