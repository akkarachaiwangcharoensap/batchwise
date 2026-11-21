import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { analyzedCustomMatch } from "../analyzed-reference";
import { lookupBenchmark } from "../benchmark-lookup";
import {
  choiceKey,
  choicePricingMode,
  matchKind,
  storedQuantityProblem,
  type PersonalChoice,
} from "../benchmark-display";
import {
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "../custom-references";
import { getItem } from "../query";
import { REFERENCE_AREAS, referenceArea } from "../reference-geography";
import type { ItemDetail, ProductChange } from "../types";
import { PROVINCE_KEY, type ItemEditScope, type UserChange } from "./contract";
import { recordReferenceHistory } from "./reference-history";
import { SHARED_ITEM_PROFILE, UserDataError } from "./server";

function referenceName(item: ItemDetail, productId: string) {
  try {
    return lookupBenchmark(item, productId, "", "", false)?.selected
      ?.original_label;
  } catch {
    return undefined;
  }
}

function comparisonFields(
  choice: PersonalChoice | null,
  item: ItemDetail,
  custom: ReturnType<typeof parseCustomReferences>,
) {
  const automatic = !choice || choice.referenceMode === "automatic";
  const suggestedCustom = automatic
    ? analyzedCustomMatch(item, custom)?.reference
    : undefined;
  const product = automatic
    ? (suggestedCustom?.id ?? item.benchmark?.product_id)
    : choice.productId;
  const label =
    custom.find((entry) => entry.id === product)?.name ??
    (product && item.benchmark?.product_id === product
      ? item.benchmark.product_name
      : null) ??
    (product &&
    choice?.benchmark?.product_id === product &&
    typeof choice.benchmark.product_name === "string"
      ? choice.benchmark.product_name
      : null) ??
    (!automatic && product ? referenceName(item, product) : null);
  const basis = choice
    ? choicePricingMode(choice)
    : suggestedCustom || !storedQuantityProblem(item)
      ? "stored"
      : "rate";
  const fields = {
    reference: product ? label || product : null,
    reference_mode: automatic
      ? "Automatic suggestions"
      : product
        ? "Manual selection"
        : "Reference removed",
    reference_match: product
      ? (automatic && item.benchmark
          ? matchKind(item.benchmark)
          : choice?.kind) === "exact"
        ? "Exact"
        : "Approximate"
      : null,
    comparison_quantity:
      basis !== "stored" && choice?.quantity
        ? [choice.quantity, choice.quantityUnit].filter(Boolean).join(" ")
        : null,
    comparison_basis: {
      stored: "Flyer size or rate",
      rate: "Price per unit",
      package: "Package price",
    }[basis],
    comparison_assumption: choice?.assumed ? "Assumed flyer quantity" : null,
  };
  return { product: product || null, fields };
}

export function itemEditRecorder(
  db: Database.Database,
  profile: string,
  input: { key: string; itemEdit: unknown }[],
): (change: UserChange, previous: string | null) => void {
  const items = new Map<string, { item: ItemDetail; scope: ItemEditScope }>();
  for (const { key, itemEdit } of input) {
    const scope = itemEdit as ItemEditScope | null;
    if (
      !scope ||
      !Number.isSafeInteger(scope.itemId) ||
      scope.itemId < 1 ||
      typeof scope.identity !== "string" ||
      !/^[a-f0-9]{64}$/.test(scope.identity) ||
      (scope.previousArea !== undefined &&
        (key !== PROVINCE_KEY ||
          typeof scope.previousArea !== "string" ||
          (!!scope.previousArea && !referenceArea(scope.previousArea))))
    )
      throw new UserDataError(400, "Invalid item edit scope.");
    const item = getItem(scope.itemId);
    if (!item || item.product_correction?.identity !== scope.identity)
      throw new UserDataError(
        409,
        "The flyer offer changed. Reload the item before editing.",
      );
    if (key !== PROVINCE_KEY && key !== choiceKey(item))
      throw new UserDataError(400, "The edit does not match this flyer offer.");
    items.set(key, { item, scope });
  }
  return ({ key, value }, previous) => {
    const edit = items.get(key);
    if (!edit) return;
    let changes: ProductChange[];
    if (key === PROVINCE_KEY) {
      const areaName = (value: string | null) =>
        REFERENCE_AREAS.find((area) => area.code === value)?.name ??
        "Flyer’s region";
      const before = areaName(edit.scope.previousArea ?? previous);
      const after = areaName(value);
      changes =
        before === after ? [] : [{ field: "reference_area", before, after }];
    } else {
      const saved = db
        .prepare("SELECT value FROM user_records WHERE profile_id=? AND key=?")
        .get(profile, CUSTOM_REFERENCES_KEY) as
        { value: string | null } | undefined;
      const library = parseCustomReferences(saved?.value ?? null);
      const before = comparisonFields(
        JSON.parse(previous ?? "null"),
        edit.item,
        library,
      );
      const after = comparisonFields(
        JSON.parse(value ?? "null"),
        edit.item,
        library,
      );
      changes = (Object.keys(before.fields) as (keyof typeof before.fields)[])
        .filter(
          (field) =>
            field !== "reference" &&
            before.fields[field] !== after.fields[field],
        )
        .map((field) => ({
          field,
          before: before.fields[field],
          after: after.fields[field],
        }));
      if (before.product !== after.product) {
        const sameLabel = before.fields.reference === after.fields.reference;
        changes.unshift({
          field: "reference",
          before: sameLabel
            ? `${before.fields.reference} (${before.product})`
            : before.fields.reference,
          after: sameLabel
            ? `${after.fields.reference} (${after.product})`
            : after.fields.reference,
        });
      }
    }
    if (changes.length)
      recordReferenceHistory(
        db,
        key === PROVINCE_KEY ? profile : SHARED_ITEM_PROFILE,
        edit.scope.identity,
        randomUUID(),
        changes,
        undefined,
        "manual",
      );
  };
}
