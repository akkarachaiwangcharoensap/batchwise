"use client";

import { useState } from "react";
import { CATEGORIES } from "@/lib/categories";
import { ANALYSIS_CATEGORIES } from "@/lib/analysis-eligibility";
import type { AnalysisFlyer } from "@/lib/analysis-presentation";
import StoreLogo from "./StoreLogo";
import CategoryLabel from "./CategoryLabel";
import { flyerDates } from "./FlyerSelection";
import Button from "./ui/Button";

export function offerCount(
  flyer: AnalysisFlyer,
  categories: readonly string[],
) {
  return categories.reduce(
    (total, category) => total + (flyer.offersByCategory[category] ?? 0),
    0,
  );
}

export default function AnalysisSelection({
  flyers,
  selected,
  categories,
  onFlyersChange,
  onCategoriesChange,
  disabled,
}: {
  flyers: AnalysisFlyer[];
  selected: string[];
  categories: string[];
  onFlyersChange: (ids: string[]) => void;
  onCategoriesChange: (keys: string[]) => void;
  disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const stores = [...new Set(flyers.map((flyer) => flyer.merchant))].filter(
    (store) => store.toLowerCase().includes(search.toLowerCase()),
  );
  const lastPage = Math.max(0, Math.ceil(stores.length / 5) - 1);
  const currentPage = Math.min(page, lastPage);
  const chosen = new Set(selected);
  const toggle = (ids: string[], checked: boolean) =>
    onFlyersChange(
      checked
        ? [...new Set([...selected, ...ids])]
        : selected.filter((id) => !ids.includes(id)),
    );
  const categoryChoice = (key: string) => (
    <label key={key} className="analysis-category-choice">
      <input
        type="checkbox"
        checked={categories.includes(key)}
        onChange={(event) =>
          onCategoriesChange(
            event.target.checked
              ? [...categories, key]
              : categories.filter((value) => value !== key),
          )
        }
      />
      <CategoryLabel category={key} />
    </label>
  );
  return (
    <fieldset className="analysis-selection" disabled={disabled}>
      <legend>Choose stores &amp; flyers to analyze</legend>
      <p className="fineprint">
        Flyers saved by the latest fetch start checked. Uncheck any you don’t
        want, or choose other stored flyers. Only active product offers will be
        analyzed.
      </p>
      <div className="actions">
        <Button
          type="button"
          onClick={() =>
            onFlyersChange(
              flyers.filter((flyer) => flyer.recent).map((flyer) => flyer.id),
            )
          }
        >
          Select recent flyers
        </Button>
        <Button
          type="button"
          onClick={() => onFlyersChange(flyers.map((flyer) => flyer.id))}
        >
          Select all flyers
        </Button>
        <Button type="button" onClick={() => onFlyersChange([])}>
          Clear flyer selection
        </Button>
      </div>
      <label className="analysis-store-search">
        Find a store
        <input
          type="search"
          value={search}
          placeholder="Store name"
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
        />
      </label>
      <p role="status" className="fineprint">
        {selected.length} of {flyers.length} flyers selected · {stores.length}{" "}
        stores
        {stores.length > 5
          ? ` · Page ${currentPage + 1} of ${lastPage + 1}`
          : ""}
      </p>
      <div
        className="analysis-store-choices"
        aria-label="Stored flyers available for analysis"
        tabIndex={0}
      >
        {!stores.length && (
          <p>
            {flyers.length
              ? "No stores match your search."
              : "No stored flyers have active product offers. Fetch current flyers and return here."}
          </p>
        )}
        {stores.slice(currentPage * 5, currentPage * 5 + 5).map((store) => {
          const rows = flyers.filter((flyer) => flyer.merchant === store);
          const count = rows.filter((flyer) => chosen.has(flyer.id)).length;
          return (
            <div className="analysis-store-choice" key={store}>
              <label className="analysis-store-heading">
                <input
                  type="checkbox"
                  aria-label={`Analyze ${store} flyers`}
                  checked={count === rows.length}
                  ref={(input) => {
                    if (input)
                      input.indeterminate = count > 0 && count < rows.length;
                  }}
                  onChange={(event) =>
                    toggle(
                      rows.map((flyer) => flyer.id),
                      event.target.checked,
                    )
                  }
                />
                <StoreLogo name={store} src={rows[0].logoUrl} />
                <strong>{store}</strong>
                <small>
                  {count}/{rows.length} flyers
                </small>
              </label>
              <details
                open={rows.some((flyer) => flyer.recent)}
                className="quiet-details"
              >
                <summary>View flyers &amp; dates ({rows.length})</summary>
                <div className="analysis-flyer-choices">
                  {rows.map((flyer) => (
                    <label key={flyer.id}>
                      <input
                        type="checkbox"
                        aria-label={`Analyze ${store}: ${flyer.name} (${flyer.id})`}
                        checked={chosen.has(flyer.id)}
                        onChange={(event) =>
                          toggle([flyer.id], event.target.checked)
                        }
                      />
                      <span>
                        <strong>{flyer.name}</strong>
                        <small>
                          {flyerDates(flyer.validFrom, flyer.validTo)}
                        </small>
                        <small>
                          {offerCount(flyer, categories)} offers in selected
                          categories
                        </small>
                        {flyer.recent && <em>Recently fetched</em>}
                      </span>
                    </label>
                  ))}
                </div>
              </details>
            </div>
          );
        })}
      </div>
      {lastPage > 0 && (
        <nav className="actions" aria-label="Analysis store pages">
          <Button
            type="button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous stores
          </Button>
          <span>
            {currentPage + 1} / {lastPage + 1}
          </span>
          <Button
            type="button"
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            Next stores
          </Button>
        </nav>
      )}
      <div className="analysis-category-selection">
        <h4>Choose categories</h4>
        <p className="fineprint">
          These five categories are selected by default. You can uncheck any of
          them.
        </p>
        <div
          className="analysis-category-choices"
          aria-label="Default analysis categories"
        >
          {ANALYSIS_CATEGORIES.map(categoryChoice)}
        </div>
        <details className="quiet-details">
          <summary>Other categories (experimental)</summary>
          <p className="workflow-note">
            Statistics Canada covers a limited set of products. Analysis and
            reference matching in additional categories may be inaccurate or
            unavailable. Review suggested details; a suitable reference is never
            guaranteed.
          </p>
          <div
            className="analysis-category-choices"
            aria-label="Additional analysis categories"
          >
            {CATEGORIES.filter(
              (category) => !ANALYSIS_CATEGORIES.includes(category.key),
            ).map((category) => categoryChoice(category.key))}
          </div>
        </details>
      </div>
    </fieldset>
  );
}
