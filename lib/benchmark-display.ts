import type { Benchmark, FlyerItem } from "./types";
export interface PriceBasis {
  factor: number;
  label: string;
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
  lb: { unit: "per_100g", factor: 0.45359237 * 10 },
  L: { unit: "per_100ml", factor: 10 },
  mL: { unit: "per_100ml", factor: 0.01 },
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
  >,
): string {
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
  productId: string;
  kind: "exact" | "approximate";
  quantity: string;
  quantityUnit: string;
  generation: string;
  benchmark: Benchmark | null;
}
export function loadChoice(key: string): PersonalChoice | null {
  try {
    const value = JSON.parse(
      localStorage.getItem(key) ?? "null",
    ) as PersonalChoice | null;
    return value &&
      typeof value.productId === "string" &&
      ["exact", "approximate"].includes(value.kind) &&
      typeof value.quantity === "string" &&
      typeof value.quantityUnit === "string" &&
      typeof value.generation === "string"
      ? value
      : null;
  } catch {
    return null;
  }
}
export function saveChoice(key: string, value: PersonalChoice | null): boolean {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event("flyer:benchmark-choice"));
    return true;
  } catch {
    return false;
  }
}
export function storedQuantityProblem(item: FlyerItem): string | null {
  const text = [
    item.name,
    item.description,
    item.pre_price_text,
    item.post_price_text,
    item.sale_story,
  ]
    .filter(Boolean)
    .join(" ");
  if (
    /\d,\d|\d\s*\/\s*\d|\d\s*(?:g|kg|ml|l)\s*\/\s*\d|\d\s*[-–]\s*\d|\d\s*(?:g|kg|ml|l)\s*[-–]|\b(?:from|starting at|up to|jusqu|or|ou)\b/i.test(
      text,
    )
  )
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
