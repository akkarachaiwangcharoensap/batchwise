/** Temporary grocery searches; shared by the URL, API and list composer. */
export const MAX_PRODUCTS = 20;
export const MAX_PRODUCT_LENGTH = 100;
export const PRODUCT_PARAMS = ["product", "product_focus"] as const;

export class ProductSearchError extends Error {}

export function normalizeProducts(values: string[]): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const term = value.trim().replace(/\s+/g, " ");
    if (!term) continue;
    if (term.length > MAX_PRODUCT_LENGTH)
      throw new ProductSearchError(
        "Each grocery can have up to 100 characters.",
      );
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
    if (terms.length > MAX_PRODUCTS)
      throw new ProductSearchError("Search up to 20 groceries at a time.");
  }
  return terms;
}

export function productSearch(
  params: Pick<URLSearchParams, "get" | "getAll" | "has">,
) {
  const active = params.has("product");
  const terms = active
    ? normalizeProducts([params.get("q") ?? "", ...params.getAll("product")])
    : [];
  const requested = (params.get("product_focus") ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  return {
    active,
    terms,
    focus: terms.find((term) => term.toLowerCase() === requested) ?? null,
  };
}

/** Preserve independent filters and keep an explicit empty-list URL. */
export function setProductSearch(
  query: string,
  values: string[],
  focus: string | null = null,
): URLSearchParams {
  const terms = normalizeProducts(values);
  const params = new URLSearchParams(query);
  for (const key of ["q", ...PRODUCT_PARAMS, "limit", "offset"])
    params.delete(key);
  for (const term of terms) params.append("product", term);
  if (!terms.length) params.set("product", "");
  if (focus && terms.includes(focus)) params.set("product_focus", focus);
  return params;
}

/** Input separators apply only to the composer, preserving literal API queries. */
export function appendProductDraft(
  query: string,
  draft: string,
): URLSearchParams {
  const current = productSearch(new URLSearchParams(query));
  return setProductSearch(query, [
    ...current.terms,
    ...draft.split(/[,\r\n]+/),
  ]);
}
