"use client";

import { useEffect, useState } from "react";
import { loadPrefs } from "@/lib/prefs";

/** Explicit return URLs win; profile preferences are read after hydration. */
export function useBrowseContext(from?: string) {
  const [browseTo, setBrowseTo] = useState(from ?? "/");
  useEffect(() => {
    const prefs = loadPrefs();
    setBrowseTo(from ?? (prefs ? `/?${prefs}` : "/"));
  }, [from]);
  return [browseTo, setBrowseTo] as const;
}
