import {
  STATSCAN_LIST_KEY,
  parseStatscanSelection,
} from "../statscan-selection";
import { parsePlan } from "../planner";
import {
  FLYER_SELECTION_PREFIX,
  FLYER_POSTAL_KEY,
  parseFlyerSelection,
  POSTAL_PATTERN,
} from "../flyer-selection";
import {
  CUSTOM_REFERENCES_KEY,
  parseCustomReferences,
} from "../custom-references";
import { referenceArea } from "../reference-geography";
import { isUserKey, PLAN_KEY, FILTERS_KEY, PROVINCE_KEY } from "./contract";

export function validateUserValue(
  key: string,
  value: unknown,
): asserts value is string | null {
  if (!isUserKey(key)) throw new Error("Unsupported personal data key.");
  if (value === null) return;
  if (typeof value !== "string" || value.length > 3_000_000)
    throw new Error("Invalid personal data value.");
  if (key === FLYER_POSTAL_KEY) {
    if (value !== "" && !POSTAL_PATTERN.test(value))
      throw new Error("Enter a valid Canadian postal code.");
  } else if (key.startsWith(FLYER_SELECTION_PREFIX)) {
    const locations = key.slice(FLYER_SELECTION_PREFIX.length).split(",");
    if (
      locations.length > 50 ||
      !locations.every((postal) => POSTAL_PATTERN.test(postal))
    )
      throw new Error("Invalid flyer selection area.");
    if (value.length > 500000)
      throw new Error("Saved flyer selection is too large.");
    parseFlyerSelection(value);
  } else if (key === CUSTOM_REFERENCES_KEY) {
    if (value.length > 200000)
      throw new Error("Custom references are too large.");
    parseCustomReferences(value);
  } else if (key === STATSCAN_LIST_KEY) {
    parseStatscanSelection(value);
  } else if (key === PLAN_KEY) {
    parsePlan(value);
  } else if (key === FILTERS_KEY) {
    if (value.length > 16000) throw new Error("Saved filters are too large.");
  } else if (key === PROVINCE_KEY) {
    if (value !== "" && !referenceArea(value))
      throw new Error("Invalid reference area.");
  } else {
    if (value.length > 250000)
      throw new Error("Saved comparison is too large.");
    const choice = JSON.parse(value);
    if (choice?.customReference !== undefined) {
      parseCustomReferences(JSON.stringify([choice.customReference]));
      if (choice.customReference.id !== choice.productId)
        throw new Error("The custom reference does not match the selection.");
    }
    if (
      !choice ||
      typeof choice !== "object" ||
      typeof choice.productId !== "string" ||
      (choice.referenceMode !== undefined &&
        !["manual", "automatic"].includes(choice.referenceMode)) ||
      choice.productId.length > 100 ||
      !["exact", "approximate"].includes(choice.kind) ||
      (choice.source !== undefined &&
        !["statscan", "custom", "none"].includes(choice.source)) ||
      typeof choice.quantity !== "string" ||
      choice.quantity.length > 100 ||
      typeof choice.quantityUnit !== "string" ||
      choice.quantityUnit.length > 100 ||
      typeof choice.generation !== "string" ||
      choice.generation.length > 1000 ||
      (choice.offerRevision !== undefined &&
        (typeof choice.offerRevision !== "string" ||
          !/^[a-f0-9]{32}$/.test(choice.offerRevision))) ||
      (choice.pricingMode !== undefined &&
        !["stored", "rate", "package"].includes(choice.pricingMode)) ||
      (choice.assumed !== undefined && typeof choice.assumed !== "boolean") ||
      !(
        choice.benchmark === undefined ||
        choice.benchmark === null ||
        (choice.benchmark &&
          typeof choice.benchmark === "object" &&
          !Array.isArray(choice.benchmark))
      )
    )
      throw new Error("Invalid saved comparison.");
  }
}
