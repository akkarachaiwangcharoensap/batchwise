/** Archive months follow the UTC expiry timestamps stored by flyer ingestion. */
export function archiveMonth(value: string | null): string {
  return value && /^(?:19|[2-9]\d)\d{2}-(?:0[1-9]|1[0-2])$/.test(value)
    ? value
    : "";
}

export function archiveMonthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

const easternDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const DAY = 86400000;

/** Stored timestamps are UTC; shopping-week dates use Eastern time consistently. */
export function flyerDay(value: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return validDay(value) ? value : null;
  const time = Date.parse(
    value.includes("T") ? value : value.replace(" ", "T") + "Z",
  );
  return Number.isFinite(time) ? easternDate.format(new Date(time)) : null;
}

function validDay(value: string): boolean {
  if (!/^(?:19|[2-9]\d)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

/** Canonical week keys are Thursday dates, never ingestion timestamps. */
export function archiveWeek(value: string | null): string {
  return value &&
    validDay(value) &&
    new Date(value + "T00:00:00Z").getUTCDay() === 4
    ? value
    : "";
}

export function weekStart(day: string): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 3) % 7));
  return date.toISOString().slice(0, 10);
}

export function currentFlyerWeek(now = new Date()): string {
  return weekStart(easternDate.format(now));
}

export function weekEnd(start: string): string {
  return new Date(Date.parse(start + "T00:00:00Z") + 6 * DAY)
    .toISOString()
    .slice(0, 10);
}

export function archiveWeekLabel(start: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).formatRange(
    new Date(start + "T00:00:00Z"),
    new Date(weekEnd(start) + "T00:00:00Z"),
  );
}

export interface ArchiveWeek {
  start: string;
  end: string;
  items: number;
  flyers: number;
  stores: number;
}

export interface ArchiveWindow {
  flyer: number;
  store: string;
  from: string | null;
  to: string | null;
  items: number;
}

/** Each row is a disjoint item-date group; sets prevent double-counting flyers/stores. */
export function summarizeWeeks(
  windows: ArchiveWindow[],
  beforeWeek?: string,
): ArchiveWeek[] {
  const weeks = new Map<
    string,
    { items: number; flyers: Set<number>; stores: Set<string> }
  >();
  for (const row of windows) {
    const from = row.from ?? row.to,
      to = row.to;
    if (!from || !to || !validDay(from) || !validDay(to) || from > to) continue;
    const until = Date.parse(weekStart(to) + "T00:00:00Z");
    for (
      let day = Date.parse(weekStart(from) + "T00:00:00Z");
      day <= until;
      day += 7 * DAY
    ) {
      const start = new Date(day).toISOString().slice(0, 10);
      if (beforeWeek && start >= beforeWeek) break;
      const week = weeks.get(start) ?? {
        items: 0,
        flyers: new Set<number>(),
        stores: new Set<string>(),
      };
      week.items += row.items;
      week.flyers.add(row.flyer);
      week.stores.add(row.store);
      weeks.set(start, week);
    }
  }
  return [...weeks]
    .map(([start, counts]) => ({
      start,
      end: weekEnd(start),
      items: counts.items,
      flyers: counts.flyers.size,
      stores: counts.stores.size,
    }))
    .sort((a, b) => b.start.localeCompare(a.start));
}
