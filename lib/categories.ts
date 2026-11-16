// Category and storage vocabulary shared by the server (filters) and the client (labels).
// Keys must match the `category` / `storage` values written by flyer_ingest.py.

export type CategoryKey =
  | "produce"
  | "meat"
  | "seafood"
  | "dairy_eggs"
  | "bakery"
  | "pantry"
  | "canned_jarred"
  | "prepared_meals"
  | "snacks_sweets"
  | "beverages"
  | "household"
  | "personal_care"
  | "baby"
  | "pet"
  | "apparel"
  | "general_merchandise"
  | "uncategorized";

export const CATEGORIES: {
  key: CategoryKey;
  label: string;
  color: string;
  food: boolean;
}[] = [
  { key: "produce", label: "Produce", color: "#4c9a2a", food: true },
  { key: "meat", label: "Meat and poultry", color: "#b8423a", food: true },
  { key: "seafood", label: "Seafood", color: "#2e7daf", food: true },
  { key: "dairy_eggs", label: "Dairy and eggs", color: "#d9a21b", food: true },
  { key: "bakery", label: "Bakery", color: "#b9803f", food: true },
  { key: "pantry", label: "Pantry staples", color: "#8a6d3b", food: true },
  {
    key: "canned_jarred",
    label: "Canned and jarred",
    color: "#5e6ad2",
    food: true,
  },
  {
    key: "prepared_meals",
    label: "Prepared meals",
    color: "#d9772b",
    food: true,
  },
  {
    key: "snacks_sweets",
    label: "Snacks and sweets",
    color: "#c2589b",
    food: true,
  },
  { key: "beverages", label: "Drinks", color: "#2aa4a4", food: true },
  { key: "household", label: "Household", color: "#7a8794", food: false },
  {
    key: "personal_care",
    label: "Personal care",
    color: "#9b7bb8",
    food: false,
  },
  { key: "baby", label: "Baby", color: "#8fb8de", food: false },
  { key: "pet", label: "Pet", color: "#a07b5b", food: false },
  { key: "apparel", label: "Clothing", color: "#6d7f99", food: false },
  {
    key: "general_merchandise",
    label: "General merchandise",
    color: "#8d8d8d",
    food: false,
  },
  {
    key: "uncategorized",
    label: "Uncategorized",
    color: "#b5bbc4",
    food: true,
  },
];

export const NON_FOOD: string[] = CATEGORIES.filter((c) => !c.food).map(
  (c) => c.key,
);
const BY_KEY = new Map(CATEGORIES.map((c) => [c.key as string, c]));

export function categoryLabel(key: string): string {
  return BY_KEY.get(key)?.label ?? key;
}
export function categoryColor(key: string): string {
  return BY_KEY.get(key)?.color ?? "#b5bbc4";
}
export function categoryOrder(key: string): number {
  const i = CATEGORIES.findIndex((c) => c.key === key);
  return i === -1 ? 999 : i;
}

export const STORAGE_OPTIONS: { key: string; label: string }[] = [
  { key: "fresh", label: "Fresh" },
  { key: "frozen", label: "Frozen" },
  { key: "shelf_stable", label: "Shelf-stable" },
  { key: "unknown", label: "Not stated" },
];

export const UNIT_OPTIONS: { key: string; label: string }[] = [
  { key: "per_100g", label: "per kg" },
  { key: "per_100ml", label: "per L" },
  { key: "per_each", label: "each" },
];

export const SORT_OPTIONS: { key: string; label: string }[] = [
  { key: "recent", label: "Flyer date (newest)" },
  { key: "name", label: "Name" },
  { key: "store", label: "Store" },
  { key: "price", label: "Flyer price, low to high" },
  { key: "unit", label: "Unit price, low to high" },
  { key: "benchmark", label: "Most below average first" },
];

export const COMPARISON_LABELS: Record<string, string> = {
  below_benchmark: "Below average",
  near_benchmark: "Near average",
  above_benchmark: "Above average",
  not_comparable: "Cannot compare",
  no_benchmark: "No reference",
};
