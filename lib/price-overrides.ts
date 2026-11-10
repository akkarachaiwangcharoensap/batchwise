import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CATEGORY_KEY_SQL } from "./category-overrides";
import type { Benchmark } from "./types";

export const PRICE_KEY_SQL = `json_array(''||${CATEGORY_KEY_SQL},i.price,i.calc_unit,i.calc_unit_price,i.calc_basis,i.pre_price_text,i.post_price_text,i.description,i.sale_story)`;
export const MANUAL_PRICE_SQL = `manual_price(${PRICE_KEY_SQL})`;
export const EFFECTIVE_PRICE_SQL = `COALESCE(${MANUAL_PRICE_SQL},i.price)`;
export const EFFECTIVE_UNIT_PRICE_SQL = `CASE WHEN ${MANUAL_PRICE_SQL} IS NULL THEN i.calc_unit_price WHEN i.price>0 AND i.calc_unit_price>0 THEN i.calc_unit_price*${MANUAL_PRICE_SQL}/i.price ELSE NULL END`;
const globalSeeds = globalThis as unknown as {
  __flyerPriceSeeds?: {
    signature: string;
    revision: string;
    entries: Map<string, number>;
  };
};
const state = (globalSeeds.__flyerPriceSeeds ??= {
  signature: "",
  revision: "none",
  entries: new Map(),
});
export function priceSeedPath() {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.FLYER_PRICE_OVERRIDES ||
      "data/curated/item-prices.json",
  );
}
export function validPrice(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 100000 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-7
  );
}
export function refreshPriceSeeds() {
  const file = priceSeedPath();
  let stat: fs.Stats;
  try {
    stat = fs.statSync(/*turbopackIgnore: true*/ file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    state.entries = new Map();
    state.signature = `${file}:missing`;
    state.revision = "none";
    return;
  }
  const signature = `${file}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  if (signature === state.signature) return;
  if (stat.size > 10000000)
    throw new Error("Price corrections exceed the supported size.");
  const raw = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"),
    data = JSON.parse(raw);
  if (
    data.version !== 1 ||
    !Array.isArray(data.entries) ||
    data.entries.length > 10000
  )
    throw new Error("Invalid price correction seed.");
  const entries = new Map<string, number>();
  for (const entry of data.entries) {
    if (
      !entry ||
      typeof entry.key !== "string" ||
      entry.key.length > 4096 ||
      !validPrice(entry.price) ||
      typeof entry.updated_at !== "string" ||
      entries.has(entry.key)
    )
      throw new Error("Invalid price correction entry.");
    const key = JSON.parse(entry.key);
    if (
      !Array.isArray(key) ||
      key.length !== 9 ||
      typeof key[0] !== "string" ||
      key.some((v) => v !== null && !["string", "number"].includes(typeof v))
    )
      throw new Error("Invalid price correction identity.");
    entries.set(entry.key, entry.price);
  }
  state.entries = entries;
  state.revision = createHash("sha256").update(raw).digest("hex");
  state.signature = signature;
}
export function manualPrice(key: unknown): number | null {
  return typeof key === "string" ? (state.entries.get(key) ?? null) : null;
}
export function priceRevision() {
  return state.revision;
}

/** Keep product/geography/reference metadata; only rescale a previously comparable price. */
export function correctedBenchmark(
  payload: unknown,
  price: unknown,
  sourcePrice: unknown,
): string | null {
  if (typeof payload !== "string") return null;
  if (price === null) return payload;
  const b = JSON.parse(payload) as Benchmark;
  if (
    !validPrice(price) ||
    typeof sourcePrice !== "number" ||
    sourcePrice <= 0 ||
    b.flyer_price == null ||
    !Number.isFinite(b.flyer_price) ||
    !["below_benchmark", "near_benchmark", "above_benchmark"].includes(
      b.status,
    ) ||
    !b.benchmark_price
  ) {
    return JSON.stringify({
      ...b,
      flyer_price: null,
      difference: null,
      percent_difference: null,
      status: b.product_id ? "not_comparable" : "no_benchmark",
      reason:
        b.reason ||
        "No reliable quantity is available for the corrected price.",
    });
  }
  const flyer_price = (b.flyer_price * price) / sourcePrice,
    difference = flyer_price - b.benchmark_price,
    percent_difference = (100 * difference) / b.benchmark_price;
  if (!Number.isFinite(flyer_price) || !Number.isFinite(percent_difference))
    return JSON.stringify({
      ...b,
      flyer_price: null,
      difference: null,
      percent_difference: null,
      status: "not_comparable",
      reason: "Corrected unit price is outside the supported range.",
    });
  const near = Number(process.env.NEAR_BENCHMARK_PCT ?? 3);
  return JSON.stringify({
    ...b,
    flyer_price,
    difference,
    percent_difference,
    status:
      Math.abs(percent_difference) <= near + 1e-9
        ? "near_benchmark"
        : difference < 0
          ? "below_benchmark"
          : "above_benchmark",
    reason:
      "Calculated using the manually corrected flyer price and unchanged source quantity evidence.",
  });
}
