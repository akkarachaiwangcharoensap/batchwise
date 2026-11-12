import {
  benchmarkBasis,
  standardBasis,
  displayedPrice,
} from "./benchmark-display";
import type { FlyerItem } from "./types";

/** Keep source records with missing titles readable without inventing a product. */
export function itemName(item: Pick<FlyerItem, "name">): string {
  return item.name?.trim() || "Unnamed flyer item";
}

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const shortDayFmt = new Intl.DateTimeFormat("en-CA", {
  month: "short",
  day: "numeric",
});
const dateTimeFmt = new Intl.DateTimeFormat("en-CA", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export const formatDay = (iso: string | null) =>
  iso ? dayFmt.format(new Date(iso)) : null;
export const formatShortDay = (iso: string | null) =>
  iso ? shortDayFmt.format(new Date(iso)) : null;
export const formatDateTime = (iso: string) =>
  dateTimeFmt.format(new Date(iso));

export function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

export function unitPriceText(item: FlyerItem): string | null {
  if (item.benchmark?.method === "personal_override")
    return item.benchmark.flyer_price == null
      ? null
      : displayedPrice(
          item.benchmark.flyer_price,
          benchmarkBasis(item.benchmark),
        );
  if (item.calc_unit_price == null || !item.calc_unit) return null;
  const basis = item.benchmark?.product_id
    ? benchmarkBasis(item.benchmark)
    : standardBasis(item.calc_unit);
  return displayedPrice(item.calc_unit_price, basis);
}

/** How we describe freshness. Anything we only guessed says so in words. */
export function storageLabel(item: FlyerItem): {
  text: string;
  certain: boolean;
} {
  const basis = item.storage_basis;
  switch (item.storage) {
    case "frozen":
      return basis === "inferred"
        ? { text: "Frozen (from product type)", certain: false }
        : { text: "Frozen", certain: true };
    case "fresh":
      return basis === "assumed"
        ? { text: "Fresh (assumed)", certain: false }
        : { text: "Fresh", certain: true };
    case "shelf_stable":
      return { text: "Shelf-stable", certain: false };
    default:
      return { text: "Storage not stated", certain: false };
  }
}

export const BASIS_TEXT: Record<string, string> = {
  name: "the product name",
  description: "the item description",
  source_category: "the category supplied with the flyer",
  none: "nothing in the flyer",
};

export const money = (n: number) => `$${n.toFixed(2)}`;

export function thumbSrc(
  item: Pick<FlyerItem, "cutout_image_url" | "image_url">,
): string | null {
  return item.cutout_image_url || item.image_url || null;
}

/** Savings are plain arithmetic on the two prices the flyer gives; nothing is estimated. */
export function savings(item: FlyerItem): number | null {
  return item.original_price != null &&
    item.price != null &&
    item.original_price > item.price
    ? item.original_price - item.price
    : null;
}

export function storageSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
