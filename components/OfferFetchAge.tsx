"use client";

import { useEffect, useState } from "react";
import { fetchAge } from "@/lib/watchlist-comparison";

export default function OfferFetchAge({ at }: { at?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const age = fetchAge(at, now);
  return (
    <span className="watch-fetch-age" data-older={age.older || undefined}>
      {age.at ? (
        <time
          dateTime={age.at}
          title={`Successfully fetched ${new Date(age.at).toLocaleString("en-CA", { timeZone: "America/Toronto" })} Eastern time`}
          suppressHydrationWarning
        >
          {age.text}
        </time>
      ) : (
        age.text
      )}
    </span>
  );
}
