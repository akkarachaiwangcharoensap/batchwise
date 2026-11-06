"use client";

import { formatDay } from "@/lib/format";

/** Renders a UTC timestamp as a day in the visitor's own time zone. */
export default function LocalDate({ iso }: { iso: string | null }) {
  if (!iso) return null;
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {formatDay(iso)}
    </time>
  );
}
