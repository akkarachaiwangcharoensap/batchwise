"use client";
import Button from "./ui/Button";
import DisclosureTitle from "@/components/DisclosureTitle";

import Link from "next/link";
import { useState } from "react";
import {
  archiveMonthLabel,
  archiveWeekLabel,
  type ArchiveWeek,
} from "@/lib/flyer-history";

export default function FlyerArchive({
  weeks,
  week,
  month,
  months,
  query,
  loading,
  onWeek,
  onMonth,
}: {
  weeks: ArchiveWeek[];
  week: string;
  month: string;
  months: { month: string; items: number }[];
  query: string;
  loading: boolean;
  onWeek: (week: string) => void;
  onMonth: (month: string) => void;
}) {
  const [shown, setShown] = useState(8);
  const selected = weeks.findIndex((entry) => entry.start === week);
  const newer = selected > 0 ? weeks[selected - 1] : null;
  const older = selected >= 0 ? weeks[selected + 1] : null;
  function weekHref(value: string) {
    const params = new URLSearchParams(query);
    params.set("period", "past");
    params.delete("month");
    params.delete("limit");
    params.delete("offset");
    if (value) params.set("week", value);
    else params.delete("week");
    return `/?${params}`;
  }
  return (
    <section
      className="weekly-archive"
      aria-labelledby="weekly-archive-heading"
      aria-busy={loading}
    >
      <header>
        <div>
          <h2 id="weekly-archive-heading">Browse by week</h2>
          <p>
            {week
              ? "Thursday–Wednesday · Eastern time"
              : "Open a saved week to browse its past offers."}
          </p>
        </div>
        {week ? (
          <Link
            className="link-btn"
            href={weekHref("")}
            scroll={false}
            aria-label="View all saved weeks"
          >
            <span aria-hidden="true">← </span>All weeks
          </Link>
        ) : null}
      </header>
      {week ? (
        <div className="weekly-archive__controls">
          <label>
            Flyer week
            <select
              className="select"
              aria-label="Flyer week"
              value={week}
              disabled={loading}
              onChange={(event) => onWeek(event.target.value)}
            >
              <option value="">All previous weeks</option>
              {week && selected < 0 ? (
                <option value={week}>{archiveWeekLabel(week)}</option>
              ) : null}
              {weeks.map((entry) => (
                <option value={entry.start} key={entry.start}>
                  {archiveWeekLabel(entry.start)}
                </option>
              ))}
            </select>
          </label>
          {week ? (
            <div
              className="weekly-archive__paging"
              role="group"
              aria-label="Navigate flyer weeks"
            >
              <Button
                icon="chevronLeft"
                type="button"
                disabled={!newer || loading}
                onClick={() => newer && onWeek(newer.start)}
              >
                Newer week
              </Button>
              <Button
                icon="chevronRight"
                type="button"
                disabled={!older || loading}
                onClick={() => older && onWeek(older.start)}
              >
                Older week
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {!week ? (
        <div className="weekly-archive__index">
          {loading && !weeks.length ? (
            <p role="status">Loading saved weeks…</p>
          ) : !weeks.length ? (
            <p>
              No saved weeks match these filters. Try clearing your search or
              store filters.
            </p>
          ) : (
            <>
              <ul
                className="weekly-archive__list"
                aria-label="Saved weekly flyer data"
              >
                {weeks.slice(0, shown).map((entry) => (
                  <li key={entry.start}>
                    <Link href={weekHref(entry.start)} scroll={false}>
                      <span>
                        <strong>{archiveWeekLabel(entry.start)}</strong>
                        <small>
                          {entry.items.toLocaleString()} offers · {entry.flyers}{" "}
                          {entry.flyers === 1 ? "flyer" : "flyers"} ·{" "}
                          {entry.stores}{" "}
                          {entry.stores === 1 ? "store" : "stores"}
                        </small>
                      </span>
                      <span className="weekly-archive__visit">View week →</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {shown < weeks.length ? (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setShown((value) => value + 12)}
                >
                  Show more weeks
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      <details className="quiet-details weekly-archive__other" open={!!month}>
        <summary className="disclosure-trigger">
          <DisclosureTitle>Other date options</DisclosureTitle>
        </summary>
        <p className="fineprint">
          Weeks run Thursday–Wednesday in Eastern time. Counts follow your
          filters. Longer offers can appear in several weeks; offers without a
          start date use their end date. The active week is under Current
          flyers.
        </p>
        <label className="archive-month">
          Flyers ended in
          <select
            className="select"
            aria-label="Flyers ended in"
            value={month}
            disabled={loading}
            onChange={(event) => onMonth(event.target.value)}
          >
            <option value="">All saved months</option>
            {month && !months.some((entry) => entry.month === month) ? (
              <option value={month}>{archiveMonthLabel(month)}</option>
            ) : null}
            {months.map((entry) => (
              <option key={entry.month} value={entry.month}>
                {archiveMonthLabel(entry.month)}
              </option>
            ))}
          </select>
        </label>
      </details>
    </section>
  );
}
