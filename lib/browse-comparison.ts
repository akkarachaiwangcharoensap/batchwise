import type { Benchmark, FlyerItem } from "./types";
import type { PersonalChoice } from "./benchmark-display";
import { CUSTOM_PREFIX, type CustomReference } from "./custom-references";
import { customComparison } from "./custom-comparison";
import { referenceArea } from "./reference-geography";

/** Personal selections win; estimates require a verified current source generation. */
export function browseComparison(
  item: FlyerItem,
  choice: PersonalChoice | null,
  sourceGeneration: string,
  area: string,
  custom: CustomReference[] = [],
): Benchmark | null {
  if (choice) {
    if (choice.productId.startsWith(CUSTOM_PREFIX))
      return customComparison(
        item,
        choice,
        custom.find((r) => r.id === choice.productId),
      );
    if (
      !choice.productId ||
      !choice.benchmark ||
      choice.generation !== sourceGeneration
    )
      return null;
    const scope =
      referenceArea(area) ||
      item.benchmark?.requested_scope ||
      item.comparison_preview?.requested_scope;
    return choice.benchmark.requested_scope === scope ? choice.benchmark : null;
  }
  if (item.benchmark?.percent_difference != null) return item.benchmark;
  if (
    sourceGeneration &&
    item.comparison_preview?.generation === sourceGeneration
  )
    return item.comparison_preview;
  return item.benchmark ?? null;
}
