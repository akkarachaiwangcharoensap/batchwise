import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CATEGORIES } from "./categories";

export const CATEGORY_KEY_SQL = `json_array(f.source_flyer_id,i.source_item_id,m.name,i.name,i.brand,COALESCE(i.valid_from,f.valid_from),COALESCE(i.valid_to,f.valid_to))`;
export const MANUAL_CATEGORY_SQL = `manual_category(${CATEGORY_KEY_SQL})`;
export const CATEGORY_SEED_LIMIT = 10000;
interface Entry {
  key: string;
  category: string;
  updated_at: string;
}
interface SeedState {
  signature: string;
  entries: Map<string, Entry>;
  revision: string;
}
const globalSeeds = globalThis as unknown as {
  __flyerCategorySeeds?: SeedState;
};
const state = (globalSeeds.__flyerCategorySeeds ??= {
  signature: "",
  entries: new Map(),
  revision: "none",
});
export function categorySeedPath(): string {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.FLYER_CATEGORY_OVERRIDES ||
      "data/curated/item-categories.json",
  );
}
/** Refresh once per DAL access; SQL callbacks only read this in-memory snapshot. */
export function refreshCategorySeeds(): void {
  const file = categorySeedPath();
  let stat: fs.Stats;
  try {
    stat = fs.statSync(/*turbopackIgnore: true*/ file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    state.entries = new Map();
    state.revision = "none";
    state.signature = `${file}:missing`;
    return;
  }
  const next = `${file}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  if (next === state.signature) return;
  if (stat.size > 10_000_000)
    throw new Error("Category corrections exceed the supported size.");
  const raw = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
  const data = JSON.parse(raw);
  if (
    data.version !== 1 ||
    !Array.isArray(data.entries) ||
    data.entries.length > CATEGORY_SEED_LIMIT
  )
    throw new Error("Invalid category correction seed.");
  const parsed = new Map<string, Entry>();
  for (const entry of data.entries) {
    if (
      !entry ||
      typeof entry.key !== "string" ||
      entry.key.length > 4096 ||
      !CATEGORIES.some((c) => c.key === entry.category) ||
      typeof entry.updated_at !== "string" ||
      parsed.has(entry.key)
    )
      throw new Error("Invalid category correction entry.");
    const key = JSON.parse(entry.key);
    if (
      !Array.isArray(key) ||
      key.length !== 7 ||
      key.some((v) => v !== null && typeof v !== "string")
    )
      throw new Error("Invalid category correction identity.");
    parsed.set(entry.key, entry);
  }
  state.entries = parsed;
  state.revision = createHash("sha256").update(raw).digest("hex");
  state.signature = next;
}
export function manualCategory(key: unknown): string | null {
  return typeof key === "string"
    ? (state.entries.get(key)?.category ?? null)
    : null;
}
export function categoryRevision(): string {
  return state.revision;
}
