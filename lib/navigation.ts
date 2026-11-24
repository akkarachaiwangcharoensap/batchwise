/** Keep utility links tied to a safe, bookmarkable Browse destination. */
export function isBrowseHref(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && (value === "/" || value.startsWith("/?"));
}

export function utilityHref(path: string, from?: string, anchor = ""): string {
  return `${path}${from ? `?${new URLSearchParams({ from })}` : ""}${anchor ? `#${anchor}` : ""}`;
}
