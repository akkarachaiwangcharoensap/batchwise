import { CATEGORIES } from "./categories";
import { validFlyerIds } from "./flyer-selection";

export interface AnalysisSelection {
  flyerIds: string[];
  categories: string[];
}
/** Only source IDs and known category keys may alter weekly scope. */
export function parseAnalysisSelection(value: unknown): AnalysisSelection {
  const scope = value as AnalysisSelection;
  if (
    !scope ||
    typeof scope !== "object" ||
    Array.isArray(scope) ||
    Object.keys(scope).some(
      (key) => !["flyerIds", "categories"].includes(key),
    ) ||
    !validFlyerIds(scope.flyerIds) ||
    !Array.isArray(scope.categories) ||
    !scope.categories.length ||
    scope.categories.length > CATEGORIES.length ||
    !scope.categories.every((category) =>
      CATEGORIES.some((entry) => entry.key === category),
    )
  )
    throw new Error("Choose at least one stored flyer and one valid category.");
  return {
    flyerIds: [...new Set(scope.flyerIds)].sort(),
    categories: [...new Set(scope.categories)].sort(),
  };
}
