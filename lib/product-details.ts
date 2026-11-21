import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  CATEGORY_KEY_SQL,
  MANUAL_CATEGORY_SQL,
  categorySeedPath,
} from "./category-overrides";
import {
  EFFECTIVE_PRICE_SQL,
  EFFECTIVE_UNIT_PRICE_SQL,
  MANUAL_PRICE_SQL,
  PRICE_KEY_SQL,
  priceSeedPath,
} from "./price-overrides";
import { choiceKey } from "./benchmark-display";
import type {
  Benchmark,
  FlyerItem,
  OfferQuantity,
  ProductChangeEvent,
  ProductCorrection,
} from "./types";

type Fields = Partial<{
  name: string;
  brand: string;
  description: string;
  quantity: OfferQuantity;
  price: number;
  category: string;
  verified_description: boolean;
}>;
type Entry = {
  price_key: string;
  source_hash: string | null;
  revision: string;
  manual: Fields;
  ai: Fields;
  reference?: ProductCorrection["reference"];
  replaced?: Partial<Record<"price" | "category", Record<string, unknown>>>;
  history?: ProductChangeEvent[];
  hidden?: string[];
  clear_through?: string;
};
type Cached<T> = { signature: string; value: T };
const files = new Map<string, Cached<unknown>>();
function read<T>(file: string): Cached<T> | null {
  try {
    const stat = fs.statSync(/*turbopackIgnore: true*/ file);
    const signature = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    const previous = files.get(file);
    if (previous?.signature === signature) return previous as Cached<T>;
    if (stat.size > 10_000_000) return null;
    const value: T = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"),
    );
    const result = { signature, value };
    if (files.size >= 12) files.clear();
    files.set(file, result);
    return result;
  } catch {
    files.delete(file);
    return null;
  }
}

function filePath() {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.PIPELINE_STATE_DIR || "data/state",
    "product-details.json",
  );
}

// Route modules can share the SQLite connection even when Next loads them
// separately. Its SQL functions must see the same corrections as each route.
const globalDetails = globalThis as unknown as {
  __flyerProductDetails?: {
    entries: Map<string, { entry: Entry; patch: string | null }>;
    patchedSourceItems: string;
    signature: string;
  };
};
const state = (globalDetails.__flyerProductDetails ??= {
  entries: new Map(),
  patchedSourceItems: "[]",
  signature: "",
});
export function refreshProductDetails() {
  const file = filePath();
  const data = read<{ version: number; offers: Record<string, Entry> }>(file);
  type Seed = { entries?: Record<string, unknown>[] };
  const prices = read<Seed>(priceSeedPath());
  const categories = read<Seed>(categorySeedPath());
  const next =
    "metadata-v2:" +
    file +
    ":" +
    (data?.signature ?? "missing") +
    ":" +
    (prices?.signature ?? "") +
    ":" +
    (categories?.signature ?? "");
  if (next === state.signature) return;
  state.signature = next;
  state.entries = new Map();
  const sourceItems = new Set<string>();
  state.patchedSourceItems = "[]";
  if (data?.value?.version !== 1 || !data.value.offers) return;
  for (const [key, entry] of Object.entries(data.value.offers)) {
    if (!entry?.manual || !entry.ai) continue;
    const fields = { ...entry.ai, ...entry.manual };
    if (
      typeof entry.ai.description === "string" &&
      entry.manual.description === undefined
    )
      fields.verified_description = true;
    const sameSeed = (
      a: Record<string, unknown> | undefined,
      b: Record<string, unknown> | undefined,
    ) =>
      !!a &&
      !!b &&
      JSON.stringify(Object.entries(a).sort()) ===
        JSON.stringify(Object.entries(b).sort());
    const ignored = {
      ignore_manual_price: sameSeed(
        entry.replaced?.price,
        prices?.value.entries?.find((seed) => seed.key === entry.price_key),
      ),
      ignore_manual_category: sameSeed(
        entry.replaced?.category,
        categories?.value.entries?.find((seed) => seed.key === key),
      ),
    };
    const patch =
      Object.keys(fields).length ||
      ignored.ignore_manual_price ||
      ignored.ignore_manual_category
        ? JSON.stringify({ ...fields, ...ignored, revision: entry.revision })
        : null;
    if (patch) {
      try {
        const sourceId: unknown = JSON.parse(key)[1];
        if (typeof sourceId !== "string") continue;
        sourceItems.add(sourceId);
      } catch {
        continue;
      }
    }
    state.entries.set(key, { entry, patch });
  }
  state.patchedSourceItems = JSON.stringify([...sourceItems]);
}

export function productRevision() {
  return state.signature.slice(state.signature.lastIndexOf("/") + 1);
}

export function productPatchIds() {
  return state.patchedSourceItems;
}

export function productPatch(
  key: unknown,
  priceKey: unknown,
  sourceHash: unknown,
): string | null {
  if (typeof key !== "string") return null;
  const row = state.entries.get(key);
  return row &&
    row.entry.price_key === priceKey &&
    row.entry.source_hash === sourceHash
    ? row.patch
    : null;
}

// SQLite builds the uncorrelated ID set once per expression. Avoid formatting
// source keys and crossing into JavaScript for every unedited offer.
const PATCH = `(CASE WHEN i.source_item_id IN (SELECT value FROM json_each(product_patch_ids())) THEN product_patch(${CATEGORY_KEY_SQL},${PRICE_KEY_SQL},i.content_hash) END)`;
const field = (name: string) => `json_extract(${PATCH},'$${name}')`;
export const PRODUCT_NAME_SQL = `COALESCE(${field(".name")},i.name)`;
export const PRODUCT_BRAND_SQL = `COALESCE(${field(".brand")},i.brand)`;
export const PRODUCT_DESCRIPTION_SQL = `COALESCE(${field(".description")},i.description)`;
const AI_PRICE_SQL = field(".price");
export const PRODUCT_RATE_SQL = field(".quantity.mode");
export const PRODUCT_MANUAL_PRICE_SQL = `CASE WHEN ${field(".ignore_manual_price")}=1 THEN NULL ELSE ${MANUAL_PRICE_SQL} END`;
export const PRODUCT_MANUAL_CATEGORY_SQL = `CASE WHEN ${field(".ignore_manual_category")}=1 THEN NULL ELSE ${MANUAL_CATEGORY_SQL} END`;
export const PRODUCT_PRICE_SQL = `COALESCE(${PRODUCT_MANUAL_PRICE_SQL},${AI_PRICE_SQL},i.price)`;
export const PRODUCT_UNIT_SQL = `COALESCE(${field(".quantity.unit")},i.calc_unit)`;
export const PRODUCT_UNIT_PRICE_SQL = `CASE WHEN ${PRODUCT_RATE_SQL} IS NOT NULL THEN ${PRODUCT_PRICE_SQL}/${field(".quantity.divisor")} WHEN ${PRODUCT_PRICE_SQL} IS i.price THEN i.calc_unit_price WHEN i.price>0 AND i.calc_unit_price>0 THEN i.calc_unit_price*${PRODUCT_PRICE_SQL}/i.price ELSE NULL END`;
export const PRODUCT_BASIS_SQL = `CASE ${PRODUCT_RATE_SQL} WHEN 'rate' THEN 'priced per '||${field(".quantity.text")} WHEN 'package' THEN 'package size '||${field(".quantity.text")} ELSE i.calc_basis END`;
export const PRODUCT_POST_SQL = `CASE ${PRODUCT_RATE_SQL} WHEN 'rate' THEN '/'||${field(".quantity.text")} WHEN 'package' THEN NULL ELSE i.post_price_text END`;
export const PRODUCT_DISPLAY_SQL = `CASE WHEN ${MANUAL_PRICE_SQL} IS NULL AND ${AI_PRICE_SQL} IS NULL AND ${PRODUCT_RATE_SQL} IS NULL THEN i.price_display ELSE NULL END`;
export const PRODUCT_PATCH_SQL = PATCH;
export const PRODUCT_IDENTITY_SQL = `identity_category(${PRODUCT_NAME_SQL},${PRODUCT_BRAND_SQL})`;
export const PRODUCT_CATEGORY_SQL = `COALESCE(${PRODUCT_MANUAL_CATEGORY_SQL},${field(".category")},${PRODUCT_IDENTITY_SQL},i.category)`;
export const PRODUCT_CATEGORY_BASIS_SQL = `CASE WHEN ${PRODUCT_MANUAL_CATEGORY_SQL} IS NOT NULL THEN 'manual' WHEN ${field(".category")} IS NOT NULL THEN 'analysis' WHEN ${PRODUCT_IDENTITY_SQL} IS NOT NULL THEN 'name' ELSE i.category_basis END`;
export const PRODUCT_COMPARE_CHANGED_SQL = `(${PATCH} IS NOT NULL)`;
export const PRODUCT_PRICE_BASIS_SQL = `CASE WHEN ${PRODUCT_MANUAL_PRICE_SQL} IS NOT NULL THEN 'manual' WHEN ${AI_PRICE_SQL} IS NOT NULL THEN 'analysis' ELSE 'source' END`;
export const PRODUCT_CHOICE_SQL = `CASE WHEN ${PATCH} IS NOT NULL THEN json_array(i.name,i.brand,i.description,${EFFECTIVE_PRICE_SQL},i.calc_unit,${EFFECTIVE_UNIT_PRICE_SQL},i.post_price_text) END`;

/** Reuse a current matcher identity and observation only when the edited offer still supports them. */
export function productBenchmark(
  payload: unknown,
  patch: unknown,
  price: unknown,
  unit: unknown,
): string | null {
  if (typeof payload !== "string" || typeof patch !== "string") return null;
  const fields: Fields = JSON.parse(patch);
  if (
    fields.name !== undefined ||
    fields.brand !== undefined ||
    (fields.description !== undefined &&
      (!fields.verified_description ||
        !fields.description
          .split(/\r?\n/)
          .every(
            (line) =>
              !line.trim() ||
              /^(?:(?:product of|grown in) (?:canada|usa|united states|mexico)|canada no\.?\s*1 grade|(?:SKU:\s*|#)\d+(?:\/\d+)?)$/i.test(
                line.trim(),
              ),
          )))
  )
    return null;
  const b = JSON.parse(payload) as Benchmark;
  if (!b.product_id) return payload;
  // A corroborated origin/grade/SKU note cannot change product identity or pricing.
  if (
    fields.price === undefined &&
    fields.quantity === undefined &&
    fields.category === undefined &&
    price === b.flyer_price &&
    unit === b.unit
  )
    return payload;
  if (b.unit && unit && unit !== b.unit) return null;
  if (
    b.conditional ||
    b.stale ||
    b.confidence !== "high" ||
    typeof price !== "number" ||
    price <= 0 ||
    !b.benchmark_price ||
    unit !== b.unit
  )
    return JSON.stringify({
      ...b,
      status: "not_comparable",
      flyer_price: null,
      difference: null,
      percent_difference: null,
      reason:
        "The corrected offer and reference do not have a reliable comparable price.",
    });
  const difference = price - b.benchmark_price;
  const percent = (100 * difference) / b.benchmark_price;
  const near = Number(process.env.NEAR_BENCHMARK_PCT ?? 3);
  return JSON.stringify({
    ...b,
    flyer_price: price,
    difference,
    percent_difference: percent,
    status:
      Math.abs(percent) <= near + 1e-9
        ? "near_benchmark"
        : difference < 0
          ? "below_benchmark"
          : "above_benchmark",
    basis: fields.quantity
      ? `${fields.quantity.mode === "rate" ? "Price per" : "Package size"} ${fields.quantity.text} (corrected)`
      : b.basis,
    reason: "Calculated from the corrected offer and the current reference.",
  });
}

function legacyHistory(
  field: "price" | "category",
  file: string,
  key: string | undefined,
  source: string | number | null,
): ProductChangeEvent[] {
  if (!key) return [];
  type Row = { key: string; at?: string; updated_at?: string } & Partial<
    Record<typeof field | "before" | "after", string | number | null>
  >;
  const data = read<{ history?: Row[]; entries?: Row[] }>(file)?.value;
  const rows = (data?.history ?? []).filter((row) => row.key === key);
  const start = rows.length
    ? rows
    : (data?.entries ?? []).filter((row) => row.key === key);
  let before = source;
  return start.flatMap((row) => {
    const at = row.at ?? row.updated_at;
    if (!at) return [];
    const after = row.after === undefined ? (row[field] ?? source) : row.after;
    const prior = row.before === undefined ? before : row.before;
    const id =
      field +
      "-" +
      createHash("sha256")
        .update(JSON.stringify([key, at]))
        .digest("hex");
    const event: ProductChangeEvent = {
      id,
      at,
      actor: "manual",
      changes: [
        prior === after
          ? {
              field: field + "_source",
              before: row[field] == null ? "Manual override" : "Automatic",
              after: row[field] == null ? "Automatic" : "Manual override",
            }
          : { field, before: prior, after },
      ],
    };
    before = after;
    return [event];
  });
}

type CorrectionRow = {
  extraction_source_hash?: string | null;
  product_patch?: string | null;
  product_choice_inputs?: string | null;
};
export function offerIdentity(
  key: string,
  priceKey: string,
  sourceHash: string | null,
) {
  return createHash("sha256")
    .update(JSON.stringify([key, priceKey, sourceHash]))
    .digest("hex");
}

export function withProductDetails<T extends FlyerItem>(
  row: T & CorrectionRow,
  detailed: boolean,
): T & CorrectionRow {
  const { product_patch, product_choice_inputs, ...item } = row;
  const key = item.category_key;
  const entry = key ? state.entries.get(key)?.entry : undefined;
  const current =
    entry &&
    entry.price_key === item.price_key &&
    entry.source_hash === row.extraction_source_hash
      ? entry
      : undefined;
  if (!detailed && !product_patch && !current?.reference)
    return item as T & CorrectionRow;
  const patch = product_patch
    ? (JSON.parse(product_patch) as Fields & { revision: string })
    : null;
  const correction: ProductCorrection = {
    revision: current?.revision ?? "",
    manual_fields: Object.keys(current?.manual ?? {}),
    analysis_fields: Object.keys(current?.ai ?? {}).filter(
      (field) =>
        !current?.manual[field as keyof Fields] &&
        !(field === "price" && item.price_basis === "manual"),
    ),
    quantity: patch?.quantity ?? null,
    ...(current?.reference?.offer_revision === current?.revision &&
    current?.reference?.category === item.category &&
    current?.reference?.unit === item.calc_unit &&
    !Object.keys(current.manual).some((key) =>
      ["name", "brand", "description"].includes(key),
    )
      ? { reference: current.reference }
      : {}),
  };
  let comparisonChoiceKey: string | undefined;
  if (product_choice_inputs) {
    const [
      name,
      brand,
      description,
      price,
      calc_unit,
      calc_unit_price,
      post_price_text,
    ] = JSON.parse(product_choice_inputs);
    comparisonChoiceKey = choiceKey({
      ...row,
      name,
      brand,
      description,
      price,
      calc_unit,
      calc_unit_price,
      post_price_text,
    });
  }
  if (detailed) {
    if (key && item.price_key)
      correction.identity = offerIdentity(
        key,
        item.price_key,
        row.extraction_source_hash ?? null,
      );
    correction.history = [
      ...(entry?.history ?? []),
      ...legacyHistory(
        "price",
        priceSeedPath(),
        item.price_key,
        item.source_price ?? null,
      ),
      ...legacyHistory(
        "category",
        categorySeedPath(),
        key,
        item.suggested_category ?? null,
      ),
    ]
      .filter((event) => !entry?.hidden?.includes(event.id))
      .filter(
        (event) =>
          !entry?.clear_through ||
          compareEventTime(event.at, entry.clear_through) > 0,
      )
      .sort((a, b) => compareEventTime(b.at, a.at));
  }
  return {
    ...item,
    product_correction: correction,
    ...(patch ? { offer_revision: patch.revision } : {}),
    ...(comparisonChoiceKey
      ? { comparison_choice_key: comparisonChoiceKey }
      : {}),
  } as T & CorrectionRow;
}

// SQLite seed timestamps and Python audit timestamps can have different UTC suffixes.
export function compareEventTime(a: string, b: string): number {
  const normalize = (value: string) => {
    const [seconds, fraction = ""] = value
      .replace(/(?:Z|\+00:00)$/, "")
      .split(".");
    return seconds + "." + fraction.padEnd(6, "0");
  };
  return normalize(a).localeCompare(normalize(b));
}
