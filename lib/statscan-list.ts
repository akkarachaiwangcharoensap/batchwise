import {
  displayedPrice,
  seriesBasis,
  standardBasis,
  massDisplayBasis,
} from "./benchmark-display";
import { emailDraftLink } from "./email-draft";
import { referenceMonth } from "./reference-geography";
import { observationFlags } from "./statscan-display";
import { usableReferencePrice } from "./statscan-reference-price";
import type { StatscanReferenceList } from "./statscan-types";

export const STATSCAN_LIST_TITLE = "Statistics Canada shopping references";
export const STATSCAN_LIST_SOURCE =
  "Adapted from Statistics Canada, Monthly average retail prices for selected products, reference months shown. This does not constitute an endorsement by Statistics Canada of this product.";
export const STATSCAN_TABLE_URL =
  "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501";
export const STATSCAN_LICENCE_URL =
  "https://www.statcan.gc.ca/en/terms-conditions/open-licence";
export const STATSCAN_LIST_CAVEAT =
  "Historical averages include sales and promotions. Compare the same product and quantity.";

export interface StatscanReferenceRow {
  id: string;
  name: string;
  category: string;
  published: string | null;
  converted: string;
  month: string | null;
  flags: string;
  older: boolean;
  note: string;
}
export function statscanReferenceRows(
  list: StatscanReferenceList,
): StatscanReferenceRow[] {
  return list.entries.map(({ product_id, product, latest, newest }) => {
    let published: string | null = null;
    let converted = "";
    let month: string | null = null;
    let flags = "";
    let older = false;
    if (product && latest && usableReferencePrice(product, latest)) {
      const basis = seriesBasis(
        product.canonical_unit,
        product.unit_quantity,
        product.source_unit,
      );
      published = `$${latest.value.toFixed(2)} ${basis.label}`;
      month = latest.month;
      flags = observationFlags(latest);
      older =
        !list.month &&
        !!list.source.latestMonth &&
        latest.month !== list.source.latestMonth;
      if (product.canonical_unit) {
        const standard = standardBasis(product.canonical_unit);
        const prices = [displayedPrice(latest.canonical_price, standard)];
        if (product.canonical_unit === "per_100g")
          prices.push(
            displayedPrice(
              latest.canonical_price,
              massDisplayBasis("lb", product.canonical_unit, basis),
            ),
          );
        converted = prices.filter((price) => price !== published).join(" · ");
      }
    } else if (list.month && newest) {
      flags = observationFlags(newest);
    }
    const note = product?.member_notes.trim() ?? "";
    return {
      id: product_id,
      name: product?.original_label ?? `Unavailable product ${product_id}`,
      category: product?.category ?? "uncategorized",
      published,
      converted,
      month,
      flags,
      older,
      // Numeric notes are footnote references. The source link resolves them.
      note: /^[\d,;\s]+$/.test(note) ? "" : note,
    };
  });
}
const line = (value: string) => value.replace(/\p{Cc}+/gu, " ");
export function statscanListScope(list: StatscanReferenceList): string {
  return [
    line(list.geography.original_label),
    list.month ? referenceMonth(list.month) : "Latest available",
    "CAD",
  ].join(" · ");
}

export function statscanPriceSummary(
  row: StatscanReferenceRow,
  month?: string,
): string {
  return [
    row.published ?? "Price unavailable",
    row.converted && `${row.converted} calculated`,
    !month && row.month && referenceMonth(row.month),
    row.older && "Older reference",
    row.flags && `Source flag ${line(row.flags)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function statscanListText(list: StatscanReferenceList): string {
  return [
    STATSCAN_LIST_TITLE,
    statscanListScope(list),
    "",
    ...statscanReferenceRows(list).map(
      (row) =>
        `[ ] ${line(row.name)} — ${statscanPriceSummary(row, list.month)}`,
    ),
    "",
    STATSCAN_LIST_CAVEAT,
    STATSCAN_LIST_SOURCE,
    `Source table 18-10-0245-01: ${STATSCAN_TABLE_URL}`,
    `Statistics Canada Open Licence: ${STATSCAN_LICENCE_URL}`,
  ].join("\n");
}
export function statscanListMailto(text: string): string {
  return emailDraftLink(STATSCAN_LIST_TITLE, text);
}
