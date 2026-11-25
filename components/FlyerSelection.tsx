"use client";

import { useState } from "react";
import type { FlyerCatalog } from "@/lib/flyer-selection";
import StoreLogo from "./StoreLogo";
import Button from "./ui/Button";

export function flyerDates(first: string | null, last: string | null) {
  const date = (value: string | null) => {
    const day = value?.slice(0, 10);
    const stamp = day ? Date.parse(`${day}T12:00:00Z`) : NaN;
    return Number.isFinite(stamp)
      ? new Date(stamp).toLocaleDateString("en-CA", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })
      : "Date unavailable";
  };
  return `${date(first)} – ${date(last)}`;
}

export default function FlyerSelection({
  catalog,
  selected,
  onChange,
  disabled,
  step,
  stores,
  onStoresChange,
}: {
  catalog: FlyerCatalog;
  selected: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
  step: number;
  stores: string[];
  onStoresChange: (stores: string[]) => void;
}) {
  const [week, setWeek] = useState("");
  const ids = new Set(selected);
  const allStores = [...new Set(catalog.flyers.map((flyer) => flyer.store))];
  const visible = catalog.flyers.filter((flyer) =>
    stores.includes(flyer.store),
  );
  const weeks = [
    ...new Set(
      visible
        .map((flyer) => flyer.validFrom?.slice(0, 10))
        .filter((value): value is string => !!value),
    ),
  ].sort();
  const shown = visible.filter(
    (flyer) =>
      !week || !weeks.includes(week) || flyer.validFrom?.slice(0, 10) === week,
  );
  return (
    <fieldset className="flyer-selection guided-selection" disabled={disabled}>
      <legend className="sr-only">
        {step === 1 ? "Select stores" : "Select flyers"}
      </legend>
      <div className="actions">
        <Button
          type="button"
          onClick={() =>
            step === 1
              ? onStoresChange(allStores)
              : onChange([...new Set([...selected, ...shown.map((f) => f.id)])])
          }
        >
          Select all
        </Button>
        <Button
          type="button"
          onClick={() =>
            step === 1
              ? onStoresChange([])
              : onChange(
                  selected.filter((id) => !shown.some((f) => f.id === id)),
                )
          }
        >
          Deselect all
        </Button>
        {step === 2 && weeks.length > 1 && (
          <label className="week-filter">
            Starting date{" "}
            <select
              value={weeks.includes(week) ? week : ""}
              onChange={(e) => setWeek(e.target.value)}
            >
              <option value="">All weeks</option>
              {weeks.map((date) => (
                <option key={date} value={date}>
                  {flyerDates(date, date).split(" – ")[0]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p role="status" className="selection-summary">
        {step === 1
          ? `${stores.length} of ${allStores.length} stores selected`
          : `${selected.length} ${selected.length === 1 ? "flyer" : "flyers"} selected`}{" "}
        <span>· Choices remembered for this area</span>
      </p>
      {!catalog.flyers.length && (
        <p>
          No grocery flyers are available for this area. Try again later or
          change your postal code.
        </p>
      )}
      <div className={step === 1 ? "store-choice-grid" : "flyer-choice-grid"}>
        {step === 1
          ? allStores.map((store) => {
              const flyers = catalog.flyers.filter((f) => f.store === store);
              return (
                <label
                  className="store-choice"
                  key={store}
                  data-selected={stores.includes(store)}
                >
                  <input
                    type="checkbox"
                    checked={stores.includes(store)}
                    onChange={(e) =>
                      onStoresChange(
                        e.target.checked
                          ? [...stores, store]
                          : stores.filter((s) => s !== store),
                      )
                    }
                  />
                  <StoreLogo
                    name={flyers[0].merchant}
                    src={flyers[0].logoUrl}
                  />
                  <span>
                    <strong>{flyers[0].merchant}</strong>
                    <small>
                      {flyers.length} {flyers.length === 1 ? "flyer" : "flyers"}{" "}
                      available
                    </small>
                  </span>
                </label>
              );
            })
          : shown.map((flyer) => {
              const upcoming =
                !!flyer.validFrom &&
                flyer.validFrom.slice(0, 10) >
                  new Date().toLocaleDateString("en-CA", {
                    timeZone: "America/Toronto",
                  });
              return (
                <label
                  className="flyer-choice"
                  key={flyer.id}
                  data-selected={ids.has(flyer.id)}
                >
                  <input
                    type="checkbox"
                    aria-label={`${flyer.merchant}: ${flyer.name || "Flyer"} (${flyer.id})`}
                    checked={ids.has(flyer.id)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked
                          ? [...selected, flyer.id]
                          : selected.filter((id) => id !== flyer.id),
                      )
                    }
                  />
                  <StoreLogo name={flyer.merchant} src={flyer.logoUrl} />
                  <span>
                    <strong>{flyer.merchant}</strong>
                    <span>{flyer.name || "Grocery flyer"}</span>
                    <small>{flyerDates(flyer.validFrom, flyer.validTo)}</small>
                    <em>
                      {!flyer.validFrom || !flyer.validTo
                        ? "Check dates with store"
                        : upcoming
                          ? "Upcoming"
                          : "Available now"}
                    </em>
                  </span>
                </label>
              );
            })}
      </div>
    </fieldset>
  );
}
