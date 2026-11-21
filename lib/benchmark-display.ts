import { readUserValue, writeUserValue } from "./user-data/client";
import type { ItemEditScope } from "./user-data/contract";
import type { Benchmark, FlyerItem } from "./types";
export interface PriceBasis {
  factor: number;
  label: string;
}
export type PricingMode = "stored" | "rate" | "package";

/** Legacy choices did not record mode; preserve their interpretation until edited. */
export function choicePricingMode(choice: PersonalChoice): PricingMode {
  return (
    choice.pricingMode ??
    (choice.quantity
      ? Number(choice.quantity) === 1
        ? "rate"
        : "package"
      : "stored")
  );
}
export function standardBasis(unit: string | null): PriceBasis {
  return unit === "per_100g"
    ? { factor: 10, label: "per kg" }
    : unit === "per_100ml"
      ? { factor: 10, label: "per L" }
      : { factor: 1, label: "each" };
}
export function seriesBasis(
  unit: string | null,
  quantity: number | null,
  sourceUnit: string | null,
): PriceBasis {
  if (!quantity || !Number.isFinite(quantity) || quantity <= 0)
    return standardBasis(unit);
  const n = (value: number) => Number(value.toPrecision(8)).toString();
  if (sourceUnit === "kg")
    return {
      factor: quantity,
      label: quantity === 10 ? "per kg" : `per ${n(quantity / 10)} kg`,
    };
  if (sourceUnit === "g")
    return { factor: quantity, label: `per ${n(quantity * 100)} g` };
  if (sourceUnit === "l")
    return {
      factor: quantity,
      label: quantity === 10 ? "per L" : `per ${n(quantity / 10)} L`,
    };
  if (sourceUnit === "ml")
    return { factor: quantity, label: `per ${n(quantity * 100)} mL` };
  if (sourceUnit === "dozen")
    return {
      factor: quantity,
      label: quantity === 12 ? "per dozen" : `per ${n(quantity / 12)} dozen`,
    };
  if (["bag", "bags"].includes(sourceUnit ?? ""))
    return { factor: quantity, label: `per ${n(quantity)} bags` };
  return {
    factor: quantity,
    label: quantity === 1 ? "each" : `per ${n(quantity)} items`,
  };
}
export function benchmarkBasis(b: Benchmark): PriceBasis {
  const quantity =
    b.unit_quantity ??
    (b.source_price && b.benchmark_price
      ? b.source_price / b.benchmark_price
      : null);
  return seriesBasis(b.unit, quantity, b.source_unit);
}
export function displayedPrice(
  value: number | null,
  basis: PriceBasis,
): string {
  return value == null
    ? "Unavailable"
    : `$${(value * basis.factor).toFixed(2)} ${basis.label}`;
}
export function matchKind(b: Benchmark): "exact" | "approximate" {
  return (
    b.match_kind ??
    (b.method === "token_match" && b.score >= 0.9 ? "exact" : "approximate")
  );
}
export const QUANTITY_UNITS = {
  kg: { unit: "per_100g", factor: 10 },
  g: { unit: "per_100g", factor: 0.01 },
  "100g": { unit: "per_100g", factor: 1 },
  lb: { unit: "per_100g", factor: 0.45359237 * 10 },
  L: { unit: "per_100ml", factor: 10 },
  mL: { unit: "per_100ml", factor: 0.01 },
  "100mL": { unit: "per_100ml", factor: 1 },
  each: { unit: "per_each", factor: 1 },
  dozen: { unit: "per_each", factor: 12 },
} as const;
export function explicitUnitPrice(
  price: number,
  quantity: number,
  unit: string,
  canonicalUnit: string | null,
): number | null {
  if (
    !(unit in QUANTITY_UNITS) ||
    !Number.isFinite(price) ||
    !Number.isFinite(quantity) ||
    price <= 0 ||
    quantity <= 0
  )
    return null;
  const basis = QUANTITY_UNITS[unit as keyof typeof QUANTITY_UNITS];
  if (basis.unit !== canonicalUnit) return null;
  const result = price / (quantity * basis.factor);
  return Number.isFinite(result) && result > 0 ? result : null;
}
/** Missing per-unit input means one selected unit; an empty package input is incomplete. */
export function resolveFlyerPrice({
  item,
  quantity,
  quantityUnit,
  mode,
  canonicalUnit,
  safeStoredQuantity,
}: {
  item: Pick<FlyerItem, "price" | "calc_unit" | "calc_unit_price">;
  quantity: string;
  quantityUnit: string;
  mode: PricingMode;
  canonicalUnit: string | null;
  safeStoredQuantity: boolean;
}): {
  price: number | null;
  quantity: string;
  unit: string;
  from: "entered" | "stored" | "default";
  reason?: string;
} {
  if (mode !== "stored" && quantity !== "")
    return {
      price: explicitUnitPrice(
        item.price ?? NaN,
        Number(quantity),
        quantityUnit,
        canonicalUnit,
      ),
      quantity,
      unit: quantityUnit,
      from: "entered",
    };
  if (mode !== "package" && item.calc_unit && item.calc_unit !== canonicalUnit)
    return {
      price: null,
      quantity: "",
      unit: quantityUnit,
      from: "stored",
      reason:
        "Flyer and reference units are incompatible. Check the selected unit or reference product.",
    };
  if (
    mode !== "package" &&
    safeStoredQuantity &&
    item.calc_unit === canonicalUnit &&
    item.calc_unit_price != null &&
    Number.isFinite(item.calc_unit_price) &&
    item.calc_unit_price > 0
  )
    return {
      price: item.calc_unit_price,
      quantity: "",
      unit: quantityUnit,
      from: "stored",
    };
  if (mode === "stored")
    return {
      price: null,
      quantity: "",
      unit: quantityUnit,
      from: "stored",
      reason:
        "No reliable flyer quantity is available. Choose the pricing unit or enter the package size.",
    };
  const unit =
    QUANTITY_UNITS[quantityUnit as keyof typeof QUANTITY_UNITS]?.unit ===
    canonicalUnit
      ? quantityUnit
      : canonicalUnit === "per_100ml"
        ? "L"
        : canonicalUnit === "per_each"
          ? "each"
          : "lb";
  return mode === "rate"
    ? {
        price: explicitUnitPrice(item.price ?? NaN, 1, unit, canonicalUnit),
        quantity: "1",
        unit,
        from: "default",
      }
    : { price: null, quantity: "", unit: quantityUnit, from: "entered" };
}

/** Read only supported, explicit flyer rate denominations; package sizes remain separate. */
export function initialPriceUnit(
  item: Pick<FlyerItem, "calc_basis" | "post_price_text">,
): string {
  const rate =
    /\bpriced per ([\d.]+) (kg|g|lbs?|ml|l)\b/i.exec(item.calc_basis ?? "") ??
    /^\s*\/?\s*(?:per\s+)?([\d.]+)?\s*(kg|g|lbs?|ml|l)\b/i.exec(
      item.post_price_text ?? "",
    );
  const quantity = Number(rate?.[1] ?? 1),
    unit = rate?.[2].toLowerCase();
  if (quantity === 100 && unit === "g") return "100g";
  if (quantity === 100 && unit === "ml") return "100mL";
  return unit === "ml"
    ? "mL"
    : unit === "l"
      ? "L"
      : unit === "lbs"
        ? "lb"
        : (unit ?? "lb");
}
export function choiceKey(
  item: Pick<
    FlyerItem,
    | "item_id"
    | "name"
    | "price"
    | "calc_unit"
    | "calc_unit_price"
    | "valid_from"
    | "valid_to"
    | "description"
    | "brand"
    | "pre_price_text"
    | "post_price_text"
    | "sale_story"
  > &
    Pick<FlyerItem, "comparison_choice_key">,
): string {
  if (item.comparison_choice_key) return item.comparison_choice_key;
  return (
    "flyer:benchmark-choice:v1:" +
    JSON.stringify([
      item.item_id,
      item.name,
      item.price,
      item.calc_unit,
      item.calc_unit_price,
      item.valid_from,
      item.valid_to,
      item.description,
      item.brand,
      item.pre_price_text,
      item.post_price_text,
      item.sale_story,
    ])
  );
}
export interface PersonalChoice {
  customReference?: import("./custom-references").CustomReference;
  referenceMode?: "manual" | "automatic";
  source?: "statscan" | "custom" | "none";
  productId: string;
  kind: "exact" | "approximate";
  quantity: string;
  quantityUnit: string;
  generation: string;
  benchmark: Benchmark | null;
  pricingMode?: PricingMode;
  assumed?: boolean;
  offerRevision?: string;
}

/** Explicit reanalysis reverses a removal while retaining personal price/quantity details. */
export function restoreReferenceSuggestions(
  choice: PersonalChoice | null,
): PersonalChoice | null {
  if (!choice || choice.productId || choice.referenceMode === "automatic")
    return choice;
  return {
    ...choice,
    referenceMode: "automatic",
    source: undefined,
    productId: "",
    generation: "",
    benchmark: null,
  };
}
export function loadChoice(key: string): PersonalChoice | null {
  try {
    const value = JSON.parse(
      readUserValue(key) ?? "null",
    ) as PersonalChoice | null;
    return value &&
      typeof value.productId === "string" &&
      ["exact", "approximate"].includes(value.kind) &&
      typeof value.quantity === "string" &&
      typeof value.quantityUnit === "string" &&
      (value.referenceMode === undefined ||
        ["manual", "automatic"].includes(value.referenceMode)) &&
      (value.pricingMode === undefined ||
        ["stored", "rate", "package"].includes(value.pricingMode)) &&
      typeof value.generation === "string"
      ? value
      : null;
  } catch {
    return null;
  }
}
export function saveChoice(
  key: string,
  value: PersonalChoice | null,
  itemEdit?: ItemEditScope,
): boolean {
  try {
    if (!writeUserValue(key, value ? JSON.stringify(value) : null, itemEdit))
      return false;
    window.dispatchEvent(new Event("flyer:benchmark-choice"));
    return true;
  } catch {
    return false;
  }
}
export function ambiguousQuantity(item: FlyerItem): boolean {
  const text = [
    item.name,
    item.description,
    item.pre_price_text,
    item.post_price_text,
    item.sale_story,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/(?:\bSKU:\s*|#)\d+(?:\/\d+)?\b/gi, "");
  return /\d,\d|\d\s*\/\s*\d|\d\s*(?:g|kg|ml|l)\s*\/\s*\d|\d\s*[-–]\s*\d|\d\s*(?:g|kg|ml|l)\s*[-–]|\b(?:from|starting at|up to|jusqu|or|ou)\b/i.test(
    text,
  );
}

export function storedQuantityProblem(item: FlyerItem): string | null {
  if (!item.product_correction?.quantity && ambiguousQuantity(item))
    return "The stored offer has an ambiguous quantity or alternative size. Enter the quantity for the stated offer price to compare.";
  if (
    !item.calc_unit ||
    item.calc_unit_price == null ||
    item.calc_unit_price <= 0
  )
    return "No comparable quantity is stored. Enter the quantity for the stated offer price to compare.";
  return null;
}

/** Exact international avoirdupois pound; price conversions invert quantity conversions. */
export const KILOGRAMS_PER_POUND = 0.45359237;
export function convertMassPrice(
  price: number,
  from: "kg" | "lb",
  to: "kg" | "lb",
): number | null {
  if (!Number.isFinite(price) || price < 0) return null;
  const kilograms = { kg: 1, lb: KILOGRAMS_PER_POUND };
  const result = (price * kilograms[to]) / kilograms[from];
  return Number.isFinite(result) ? result : null;
}
export function massDisplayBasis(
  mode: "series" | "kg" | "lb",
  canonicalUnit: string | null,
  nativeBasis: PriceBasis,
): PriceBasis {
  if (canonicalUnit !== "per_100g" || mode === "series") return nativeBasis;
  return mode === "kg"
    ? { factor: 10, label: "per kg" }
    : { factor: KILOGRAMS_PER_POUND * 10, label: "per lb" };
}
