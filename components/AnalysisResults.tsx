"use client";

import { useState } from "react";
import Link from "next/link";
import type { AnalysisOverview } from "@/lib/analysis-presentation";
import { resultLabels } from "@/lib/analysis-presentation";
import { categoryLabel } from "@/lib/categories";
import CategoryLabel from "./CategoryLabel";
import StoreLogo from "./StoreLogo";
import Button from "./ui/Button";
import AnalysisRecovery, { recoveryStageLabels } from "./AnalysisRecovery";

export default function AnalysisResults({
  overview,
}: {
  overview: AnalysisOverview;
}) {
  const [store, setStore] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(5);
  const items = overview.results;
  const filtered = items.filter(
    (item) =>
      (!store || item.merchant === store) &&
      (!category || item.category === category) &&
      (!status || item.status === status),
  );
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const updateFilter = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(0);
  };
  if (!items.length)
    return (
      <div className="analysis-results">
        <p>
          Saved offer results will appear here as analysis finishes. Resume
          keeps completed work and continues unfinished offers.
        </p>
      </div>
    );
  return (
    <div className="analysis-results">
      <p>
        Saved results
        {overview.resultWeek ? ` · Week of ${overview.resultWeek}` : ""}. Open
        an offer to inspect its evidence and suggested changes.
      </p>
      <div className="result-breakdown" aria-label="Result breakdown">
        {Object.entries(resultLabels).map(([key, label]) => (
          <span key={key} data-status={key}>
            <strong>
              {items
                .filter((item) => item.status === key)
                .length.toLocaleString()}
            </strong>{" "}
            {label}
          </span>
        ))}
      </div>
      <div className="analysis-filters">
        <label>
          Store
          <select
            value={store}
            onChange={(e) => updateFilter(setStore, e.target.value)}
          >
            <option value="">All stores</option>
            {[...new Set(items.map((item) => item.merchant))]
              .sort()
              .map((value) => (
                <option key={value}>{value}</option>
              ))}
          </select>
        </label>
        <label>
          Category
          <select
            value={category}
            onChange={(e) => updateFilter(setCategory, e.target.value)}
          >
            <option value="">All categories</option>
            {[...new Set(items.map((item) => item.category))]
              .sort()
              .map((value) => (
                <option key={value} value={value}>
                  {categoryLabel(value)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(e) => updateFilter(setStatus, e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(resultLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Results per page
          <select
            value={pageSize}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(0);
            }}
          >
            {[5, 10, 20].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        {(store || category || status) && (
          <button
            className="link-btn"
            onClick={() => {
              setStore("");
              setCategory("");
              setStatus("");
              setPage(0);
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <p role="status" className="fineprint">
        {filtered.length.toLocaleString()} of {items.length.toLocaleString()}{" "}
        saved results
        {filtered.length > pageSize
          ? ` · Page ${currentPage + 1} of ${lastPage + 1}`
          : ""}
      </p>
      {!filtered.length ? (
        <p className="workflow-note">
          {items.length
            ? "No results match these filters. Try a different store, category or status."
            : "Completed results will appear here as offers are processed. Work that has not finished is kept for Resume Analysis."}
        </p>
      ) : (
        <ul className="analysis-result-list">
          {filtered
            .slice(currentPage * pageSize, currentPage * pageSize + pageSize)
            .map((item) => (
              <li key={item.item_id}>
                <StoreLogo
                  name={item.merchant}
                  src={
                    overview.stores.find(
                      (store) => store.name === item.merchant,
                    )?.logoUrl
                  }
                />
                <div>
                  <Link
                    href={`/item/${item.item_id}?tab=analysis`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.name}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </Link>
                  <small>{item.merchant}</small>
                  <CategoryLabel category={item.category} />
                  {item.phase && (
                    <small>
                      Stopped at:{" "}
                      {recoveryStageLabels[item.phase] ?? "Analysis"}
                    </small>
                  )}
                  {item.reason && <small>{item.reason}</small>}
                </div>
                <span className="analysis-status" data-status={item.status}>
                  {resultLabels[item.status]}
                </span>
                {item.recovery && (
                  <AnalysisRecovery
                    itemId={item.item_id}
                    origin={item.recovery}
                  />
                )}
              </li>
            ))}
        </ul>
      )}
      {lastPage > 0 && (
        <nav className="actions" aria-label="Analysis results pages">
          <Button
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </Button>
          <span>
            {currentPage + 1} / {lastPage + 1}
          </span>
          <Button
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </Button>
        </nav>
      )}
      <p className="fineprint">
        Skipped totals can also include unsupported categories excluded before
        processing; these do not each have a saved result.
      </p>
    </div>
  );
}
