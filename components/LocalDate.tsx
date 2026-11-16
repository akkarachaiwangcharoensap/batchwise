"use client";

import { formatDay } from "@/lib/format";

/** Renders a UTC timestamp as a day in the visitor's own time zone. */
export default function LocalDate({
  iso,
  year = false,
  timeZone,
}: {
  iso: string | null;
  year?: boolean;
  timeZone?: string;
}) {
  if (!iso) return null;
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {year || timeZone
        ? new Date(iso).toLocaleDateString("en-CA", {
            month: "short",
            day: "numeric",
            ...(year ? { year: "numeric" as const } : {}),
            timeZone,
          })
        : formatDay(iso)}
    </time>
  );
}
