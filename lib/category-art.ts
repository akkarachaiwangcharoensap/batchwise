import type { CategoryKey } from "./categories";

/** Presentation-only: source category keys and filtering remain unchanged. */
export const CATEGORY_ART = {
  produce: "produce",
  meat: "meat",
  seafood: "seafood",
  dairy_eggs: "dairy_eggs",
  bakery: "bakery",
  pantry: "pantry",
  canned_jarred: "canned_jarred",
  prepared_meals: "prepared_meals",
  snacks_sweets: "snacks_sweets",
  beverages: "beverages",
  household: "household",
  personal_care: "personal_care",
  baby: "baby",
  pet: "pet",
  apparel: "apparel",
  general_merchandise: "general_merchandise",
  uncategorized: "uncategorized",
} as const satisfies Record<CategoryKey, string>;

export function categoryArtSrc(category: string): string {
  const key =
    category === "all"
      ? "all"
      : Object.hasOwn(CATEGORY_ART, category)
        ? CATEGORY_ART[category as CategoryKey]
        : CATEGORY_ART.uncategorized;
  return `/illustrations/categories/${key}.svg`;
}
