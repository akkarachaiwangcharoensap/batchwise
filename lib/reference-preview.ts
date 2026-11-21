import { hasPurchaseConditions, lookupBenchmark } from "./benchmark-lookup";
import {
  ambiguousQuantity,
  matchKind,
  storedQuantityProblem,
} from "./benchmark-display";
import { referenceComparison } from "./reference-comparison";
import type { BenchmarkLookup, FlyerItem } from "./types";
import { sharedChoice } from "./shared-comparisons";

/** Read the active reference only for a current, compatible analysis overlay. */
export function appliedReferences(
  postal = "",
  province = "",
  forAnalysis = false,
) {
  const quotes = new Map<string, BenchmarkLookup | null>();
  return <T extends FlyerItem>(item: T): T => {
    if (!forAnalysis && sharedChoice(item)) return item;
    const reference = item.product_correction?.reference;
    const flyer = (item as T & { flyer_id?: number }).flyer_id;
    if (
      !reference ||
      !flyer ||
      storedQuantityProblem(item) ||
      hasPurchaseConditions(item)
    )
      return item;
    const key = JSON.stringify([flyer, item.valid_from, reference.product_id]);
    if (!quotes.has(key)) {
      try {
        quotes.set(
          key,
          lookupBenchmark(
            { ...item, flyer_id: flyer },
            reference.product_id,
            postal,
            province,
            false,
          ),
        );
      } catch {
        quotes.set(key, null);
      }
    }
    const quote = quotes.get(key);
    if (
      !quote?.observation ||
      quote.generation !== reference.generation ||
      quote.selected?.canonical_unit !== item.calc_unit ||
      quote.selected?.category !== item.category ||
      quote.stale ||
      quote.conditional
    )
      return item;
    const comparison = referenceComparison(item, quote, {
      pricingMode: "stored",
    });
    if (!comparison || comparison.percent_difference == null) return item;
    return {
      ...item,
      benchmark: {
        ...comparison,
        method: "verified_analysis",
        explanation: `Offer analysis confirmed ${reference.series} against the current Statistics Canada catalog and flyer quantity.`,
        reason:
          "Calculated from the verified flyer quantity and current reference.",
      },
    };
  };
}

/** One quote cache per DAL operation; previews never change stored comparisons or filters. */
export function referencePreviews(postal = "", province = "") {
  const quotes = new Map<string, BenchmarkLookup | null>();
  const apply = appliedReferences(postal, province);
  return <T extends FlyerItem>(item: T): T => {
    item = apply(item);
    if (sharedChoice(item)) return item;
    const product = item.benchmark?.product_id;
    const flyer = (item as T & { flyer_id?: number }).flyer_id;
    if (
      !product ||
      !flyer ||
      item.benchmark?.percent_difference != null ||
      item.price == null ||
      item.price <= 0 ||
      ambiguousQuantity(item)
    )
      return item;
    const text = [
      item.name,
      item.description,
      item.sale_story,
      item.pre_price_text,
      item.post_price_text,
      item.price_display,
    ].join(" ");
    if (
      /\b(?:members?|membres?|limit|limite|when you buy|minimum|must buy|achat)\b|\d\s*(?:\/|for|pour)\s*\$/i.test(
        text,
      )
    )
      return item;
    const key = JSON.stringify([
      flyer,
      item.valid_from?.slice(0, 7),
      product,
      postal,
      province,
    ]);
    if (!quotes.has(key)) {
      try {
        quotes.set(
          key,
          lookupBenchmark(
            { ...item, flyer_id: flyer },
            product,
            postal,
            province,
          ),
        );
      } catch {
        quotes.set(key, null);
      }
    }
    const quote = quotes.get(key);
    if (!quote || quote.conditional) return item;
    const preview = referenceComparison(
      item,
      { ...quote, safeStoredQuantity: !storedQuantityProblem(item) },
      {
        method: "reference_preview",
        kind: matchKind(item.benchmark!),
      },
    );
    return preview?.percent_difference != null
      ? { ...item, comparison_preview: preview }
      : item;
  };
}
