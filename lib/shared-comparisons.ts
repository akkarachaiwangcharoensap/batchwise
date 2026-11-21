import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CHOICE_PREFIX, SHARED_ITEM_PROFILE } from "./user-data/contract";
import { choiceKey, type PersonalChoice } from "./benchmark-display";
import { customComparison } from "./custom-comparison";
import type { FlyerItem } from "./types";

const globalComparisons = globalThis as unknown as {
  __sharedComparisons?: {
    signature: string;
    choices: Map<string, PersonalChoice>;
    ids: string;
    revision: string;
  };
};
const state = (globalComparisons.__sharedComparisons ??= {
  signature: "",
  choices: new Map(),
  ids: "[]",
  revision: "",
});

/** One read-only snapshot per user DB/WAL revision, never one query per offer. */
export function refreshSharedComparisons() {
  const file = path.resolve(process.env.USER_DB || "data/user.db");
  const signature = [file, file + "-wal"]
    .map((name) => {
      try {
        const s = fs.statSync(name);
        return `${name}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
      } catch {
        return `${name}:missing`;
      }
    })
    .join("|");
  if (state.signature === signature && state.revision) return;
  const choices = new Map<string, PersonalChoice>();
  const ids = new Set<number>();
  if (fs.existsSync(file)) {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      if (
        db
          .prepare("SELECT 1 FROM sqlite_master WHERE name='user_records'")
          .get()
      ) {
        const rows = db
          .prepare(
            "SELECT key,value FROM user_records WHERE profile_id=? AND value IS NOT NULL",
          )
          .all(SHARED_ITEM_PROFILE) as { key: string; value: string }[];
        for (const row of rows) {
          if (!row.key.startsWith(CHOICE_PREFIX)) continue;
          try {
            const choice: PersonalChoice = JSON.parse(row.value);
            const id = JSON.parse(row.key.slice(CHOICE_PREFIX.length))[0];
            const automatic =
              choice.referenceMode === "automatic" &&
              (choice.assumed ||
                (!choice.quantity &&
                  (!choice.pricingMode || choice.pricingMode === "stored")));
            if (automatic || !Number.isSafeInteger(id)) continue;
            choices.set(row.key, choice);
            ids.add(id);
          } catch {
            /* Ignore unsupported legacy keys; retain their stored values. */
          }
        }
      }
    } finally {
      db.close();
    }
  }
  state.signature = signature;
  state.choices = choices;
  state.ids = JSON.stringify([...ids]);
  state.revision = createHash("sha256")
    .update(JSON.stringify([...choices].sort(([a], [b]) => a.localeCompare(b))))
    .digest("hex");
}

export function sharedComparisonRevision() {
  return state.revision;
}
export function sharedComparisonIds() {
  return state.ids;
}
export function sharedChoice(item: FlyerItem) {
  return state.choices.get(choiceKey(item));
}

export function sharedComparison(
  raw: string,
  effectiveRaw: string,
  generation: string,
  scope: string,
  revision: string | null,
) {
  const values = JSON.parse(raw);
  const [
    item_id,
    name,
    price,
    calc_unit,
    calc_unit_price,
    valid_from,
    valid_to,
    description,
    brand,
    pre_price_text,
    post_price_text,
    sale_story,
  ] = values;
  const isoDate = (date: string | null) =>
    date && !date.includes("T") ? date.replace(" ", "T") + "Z" : date;
  const original = {
    item_id,
    name,
    price,
    calc_unit,
    calc_unit_price,
    valid_from: isoDate(valid_from),
    valid_to: isoDate(valid_to),
    description,
    brand,
    pre_price_text,
    post_price_text,
    sale_story,
  } as FlyerItem;
  const choice = state.choices.get(choiceKey(original));
  if (!choice) return null;
  const effective = { ...original, ...JSON.parse(effectiveRaw) } as FlyerItem;
  const unavailable = JSON.stringify({
    status: "no_benchmark",
    product_id: null,
    method: "manual_selection",
    confidence: "none",
    reason: choice.productId
      ? "The selected reference needs a current comparison for this offer and area."
      : "Reference removed for this listing.",
  });
  if (!choice.productId) return unavailable;
  if (choice.source === "custom") {
    const comparison = customComparison(
      effective,
      choice,
      choice.customReference,
    );
    return comparison ? JSON.stringify(comparison) : unavailable;
  }
  if (
    !choice.benchmark ||
    choice.offerRevision !== (revision ?? undefined) ||
    choice.generation !== generation ||
    (scope && choice.benchmark.requested_scope !== scope)
  )
    return unavailable;
  return JSON.stringify(choice.benchmark);
}
