export interface TrendObservation {
  month: string;
  value: number | null;
  flags: string;
  reason?: string;
  sourceValue?: number | null;
}
export interface CalendarPoint extends TrendObservation {
  missingReason: string | null;
}
export const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export function trendYears(history: TrendObservation[]): number[] {
  return [
    ...new Set(
      history
        .filter((p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month))
        .map((p) => Number(p.month.slice(0, 4))),
    ),
  ].sort((a, b) => b - a);
}
export function calendarYear(
  history: TrendObservation[],
  year: number,
  publishedThrough?: string | null,
): CalendarPoint[] {
  const byMonth = new Map(history.map((p) => [p.month, p]));
  const last = history.reduce(
    (latest, p) => (p.month > latest ? p.month : latest),
    "",
  );
  return MONTH_LABELS.map((_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, "0")}`;
    const found = byMonth.get(month);
    const value = found?.value;
    return {
      month,
      value:
        value != null && Number.isFinite(value) && value > 0 ? value : null,
      flags: found?.flags ?? "",
      ...(found && "sourceValue" in found
        ? { sourceValue: found.sourceValue }
        : {}),
      missingReason:
        value != null && Number.isFinite(value) && value > 0
          ? null
          : found?.reason
            ? found.reason
            : month > (publishedThrough ?? last)
              ? "Not published yet"
              : "No published price",
    };
  });
}
