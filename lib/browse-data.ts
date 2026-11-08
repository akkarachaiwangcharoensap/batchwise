import type { ApiError, ItemsResponse } from "./types";

/** A fresh items response carries its own generation; optional admin status never gates browsing. */
export async function loadItems(
  filterKey: string,
  limit: number,
  signal: AbortSignal,
  previous: ItemsResponse | null = null,
): Promise<ItemsResponse> {
  let result = previous;
  for (
    let offset = previous?.items.length ?? 0;
    offset < limit;
    offset += 200
  ) {
    const params = new URLSearchParams(filterKey);
    params.set("limit", String(Math.min(200, limit - offset)));
    params.set("offset", String(offset));
    const response = await fetch(`/api/items?${params}`, {
      signal,
      cache: "no-store",
    });
    const body = (await response.json()) as ItemsResponse & ApiError;
    if (!response.ok) throw body;
    if (
      result &&
      result.meta.datasets?.generation !== body.meta.datasets?.generation
    ) {
      // A new release arrived between pages. Rebuild the view rather than mixing generations.
      if (previous) return loadItems(filterKey, limit, signal);
      throw { error: "Data changed while loading. Retry this view." };
    }
    result = result
      ? { ...body, items: [...result.items, ...body.items] }
      : body;
    if (result.items.length >= body.total) break;
  }
  return result!;
}
