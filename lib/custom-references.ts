/** Personal point estimates. These are never published StatCan observations. */
export const CUSTOM_REFERENCES_KEY = "flyer:custom-references:v1";
export const CUSTOM_PREFIX = "custom:";
export const CUSTOM_UNITS = {
  kg: { unit: "per_100g", factor: 10 },
  g: { unit: "per_100g", factor: 0.01 },
  "100g": { unit: "per_100g", factor: 1 },
  lb: { unit: "per_100g", factor: 4.5359237 },
  L: { unit: "per_100ml", factor: 10 },
  mL: { unit: "per_100ml", factor: 0.01 },
  "100mL": { unit: "per_100ml", factor: 1 },
  each: { unit: "per_each", factor: 1 },
  dozen: { unit: "per_each", factor: 12 },
} as const;
export interface CustomReference {
  id: string;
  name: string;
  price: number;
  quantity: number;
  unit: keyof typeof CUSTOM_UNITS;
  date: string;
  area: string;
  notes: string;
}
export function parseCustomReferences(raw: string | null): CustomReference[] {
  const rows: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > 100)
    throw new Error("Keep at most 100 custom references.");
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw new Error("Invalid custom reference.");
    const r = row as CustomReference;
    if (
      typeof r.id !== "string" ||
      !/^custom:[a-zA-Z0-9-]{1,64}$/.test(r.id) ||
      ids.has(r.id) ||
      typeof r.name !== "string" ||
      !r.name.trim() ||
      r.name.length > 150 ||
      typeof r.price !== "number" ||
      !Number.isFinite(r.price) ||
      r.price <= 0 ||
      r.price > 100000 ||
      typeof r.quantity !== "number" ||
      !Number.isFinite(r.quantity) ||
      r.quantity < 0.000001 ||
      r.quantity > 1000000 ||
      typeof r.unit !== "string" ||
      !Object.hasOwn(CUSTOM_UNITS, r.unit) ||
      typeof r.date !== "string" ||
      (r.date !== "" &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
          new Date(r.date).toISOString().slice(0, 10) !== r.date)) ||
      typeof r.area !== "string" ||
      r.area.length > 150 ||
      typeof r.notes !== "string" ||
      r.notes.length > 1000
    )
      throw new Error(
        "Enter a name, positive CAD price and quantity, and a valid unit/date.",
      );
    ids.add(r.id);
  }
  return rows as CustomReference[];
}
export function customPrice(reference: CustomReference) {
  const basis = CUSTOM_UNITS[reference.unit];
  return {
    unit: basis.unit,
    quantity: reference.quantity * basis.factor,
    price: reference.price / (reference.quantity * basis.factor),
  };
}
export function customProduct(reference: CustomReference) {
  const basis = customPrice(reference);
  return {
    product_id: reference.id,
    display_name: reference.name,
    original_label: `${reference.name} · $${reference.price} / ${reference.quantity} ${reference.unit}`,
    canonical_unit: basis.unit,
    unit_quantity: basis.quantity,
    source_unit:
      basis.unit === "per_100g"
        ? "g"
        : basis.unit === "per_100ml"
          ? "ml"
          : "each",
    category: "custom",
  };
}
