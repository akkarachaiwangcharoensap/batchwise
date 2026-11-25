"use client";

import { useState } from "react";

/** Source artwork only; initials identify a store when its logo is unavailable. */
export default function StoreLogo({
  name,
  src,
}: {
  name: string;
  src?: string | null;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const safe = src && /^https:\/\//i.test(src) && failed !== src;
  return safe ? (
    <img
      className="store-logo"
      src={src}
      width={44}
      height={44}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  ) : (
    <span className="store-logo store-logo--fallback" aria-hidden="true">
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
