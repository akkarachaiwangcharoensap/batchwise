import type { Benchmark, FlyerItem } from "./types";
import type { PersonalChoice } from "./benchmark-display";
import { CUSTOM_PREFIX, type CustomReference } from "./custom-references";
import { customComparison } from "./custom-comparison";
import { referenceArea } from "./reference-geography";
import { analyzedCustomComparison } from "./analyzed-reference";

/** Personal selections win; estimates require a verified current source generation. */
export function browseComparison(
  item: FlyerItem,
  choice: PersonalChoice | null,
  sourceGeneration: string,
  area: string,
  custom: CustomReference[] = [],
): Benchmark | null {
  if (choice && choice.referenceMode !== "automatic") {
    if (choice.productId.startsWith(CUSTOM_PREFIX))
      return customComparison(
        item,
        choice,
        custom.find((r) => r.id === choice.productId),
      );
    if (
      !choice.productId ||
      !choice.benchmark ||
      choice.offerRevision !== item.offer_revision ||
      choice.generation !== sourceGeneration
    )
      return null;
    const scope =
      referenceArea(area) ||
      item.benchmark?.requested_scope ||
      item.comparison_preview?.requested_scope;
    return choice.benchmark.requested_scope === scope ? choice.benchmark : null;
  }
  const automaticCustom = analyzedCustomComparison(item, custom, choice);
  if (automaticCustom) return automaticCustom;
  if (
    choice?.referenceMode === "automatic" &&
    choice.productId === item.benchmark?.product_id &&
    choice.benchmark &&
    choice.offerRevision === item.offer_revision &&
    choice.generation === sourceGeneration &&
    choice.benchmark.requested_scope ===
      (referenceArea(area) || item.benchmark?.requested_scope)
  )
    return choice.benchmark;
  if (
    choice?.referenceMode === "automatic" &&
    item.benchmark?.product_id &&
    (choice.quantity || (choice.pricingMode && choice.pricingMode !== "stored"))
  )
    return null;
  if (item.benchmark?.percent_difference != null) return item.benchmark;
  if (
    sourceGeneration &&
    item.comparison_preview?.generation === sourceGeneration
  )
    return item.comparison_preview;
  return item.benchmark ?? null;
}
