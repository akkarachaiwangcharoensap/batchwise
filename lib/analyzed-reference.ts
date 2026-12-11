import { coreTokens, compatibleQualifiers } from "./similar";
import { customProduct, type CustomReference } from "./custom-references";
import { customComparison } from "./custom-comparison";
import type { Benchmark, FlyerItem } from "./types";
import vocabulary from "../data/curated/produce-reference-aliases.json";
import { choicePricingMode, type PersonalChoice } from "./benchmark-display";

const aliases = new Map(Object.entries(vocabulary.aliases));
const normalize = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/\borganics\b/giu, "organic");
// Translate whole expressions before tokenization splits compounds or strips a final s.
const titleTerms = new Map(
  Object.entries(vocabulary.title_terms).map(([term, value]) => [
    normalize(term),
    value,
  ]),
);
const titlePattern = new RegExp(
  "\\b(?:" +
    [...titleTerms.keys()]
      .sort((a, b) => b.length - a.length)
      .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|") +
    ")\\b",
  "g",
);
const GENERIC = new Set([
  "produce",
  "fruit",
  "vegetable",
  "food",
  "grocery",
  "item",
  "special",
  "sale",
  "deal",
]);

function identity(name: string): string[] | null {
  const parts = name.split("|").map((part) => {
    const title = normalize(part).replace(titlePattern, (term) =>
      titleTerms.get(term)!,
    );
    const tokens = coreTokens(title).map((word) => aliases.get(word) ?? word);
    return [...new Set(tokens)].sort();
  });
  // Bilingual duplicates are one offer only when every part says the same thing.
  if (
    parts.some((part) => !part.length || part.join("|") !== parts[0].join("|"))
  )
    return null;
  return parts[0];
}

/** Explicit clarification is profile-scoped and can name references outside produce. */
export function clarificationCustomMatch(
  query: string,
  unit: string | null,
  references: CustomReference[],
) {
  const own = identity(query);
  const named = references.filter(
    (reference) =>
      reference.id === query ||
      normalize(reference.name) === normalize(query) ||
      (own?.length &&
        identity(reference.name)?.join("|") === own.join("|") &&
        compatibleQualifiers(query, reference.name)),
  );
  const compatible = named.filter(
    (reference) => !unit || customProduct(reference).canonical_unit === unit,
  );
  return compatible.length === 1
    ? { status: "matched" as const, reference: compatible[0] }
    : {
        status:
          compatible.length > 1
            ? ("ambiguous" as const)
            : named.length
              ? ("incompatible" as const)
              : ("no_match" as const),
      };
}
export interface AnalyzedCustomMatch {
  reference: CustomReference;
  general: boolean;
  note: string;
}

/** Defaults from the verified flyer title; explicit personal choices always take priority. */
export function analyzedCustomMatch(
  item: FlyerItem,
  references: CustomReference[],
): AnalyzedCustomMatch | null {
  if (
    item.benchmark?.product_id ||
    item.category !== "produce" ||
    !item.provenance?.automatic?.reference_eligible ||
    !["extracted", "needs_review"].includes(item.provenance.automatic.status) ||
    !item.name ||
    /\b(?:or|ou|and|et)\b|[&/]/iu.test(item.name.replace(/\d\s*\/\s*\d/g, ""))
  )
    return null;
  const own = identity(item.name);
  if (
    !own ||
    own.filter((word) => word !== "organic").every((word) => GENERIC.has(word))
  )
    return null;
  const matches = references.flatMap((reference) => {
    const target = identity(reference.name);
    if (
      !target ||
      (item.calc_unit &&
        customProduct(reference).canonical_unit !== item.calc_unit) ||
      (item.storage === "frozen" && !target.includes("frozen"))
    )
      return [];
    const exact = own.join("|") === target.join("|");
    const general =
      !exact &&
      own.includes("organic") &&
      !target.includes("organic") &&
      own.filter((word) => word !== "organic").join("|") === target.join("|");
    if (!exact && !general) return [];
    if (
      !compatibleQualifiers(
        own.filter((word) => !general || word !== "organic").join(" "),
        target.join(" "),
      )
    )
      return [];
    return [
      {
        reference,
        general,
        note: general
          ? `Organic flyer item compared with a general ${reference.name} reference; this is an approximate comparison.`
          : "Matched the verified flyer title; Custom references are personal estimates.",
      },
    ];
  });
  const preferred = matches.some((match) => !match.general)
    ? matches.filter((match) => !match.general)
    : matches;
  return preferred.length === 1 ? preferred[0] : null;
}

export function analyzedCustomReference(
  item: FlyerItem,
  references: CustomReference[],
): CustomReference | null {
  return analyzedCustomMatch(item, references)?.reference ?? null;
}

export function analyzedCustomComparison(
  item: FlyerItem,
  references: CustomReference[],
  preferences?: PersonalChoice | null,
): Benchmark | null {
  const match = analyzedCustomMatch(item, references);
  if (!match) return null;
  const reference = match.reference;
  const benchmark = customComparison(
    item,
    {
      source: "custom",
      productId: reference.id,
      kind: "approximate",
      quantity: preferences?.quantity ?? "",
      quantityUnit: preferences?.quantityUnit ?? reference.unit,
      pricingMode: preferences ? choicePricingMode(preferences) : "stored",
      assumed: preferences?.assumed,
      generation: "",
      benchmark: null,
    },
    reference,
  );
  return benchmark
    ? {
        ...benchmark,
        method: "analysis_custom_fallback",
        reference_note: match.note,
        explanation:
          "Automatically selected a unique Custom reference from the verified flyer title after analysis because no Statistics Canada product was matched. " +
          match.note,
        reason:
          benchmark.percent_difference == null
            ? benchmark.reason
            : "Calculated against the automatically selected Custom estimate using your flyer pricing details.",
      }
    : null;
}
