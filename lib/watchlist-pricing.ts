import type { FlyerItem } from "./types";
import { quote, dateOnly, today, type Need } from "./planner";
import {
  choicePricingMode,
  QUANTITY_UNITS,
  resolveFlyerPrice,
  storedQuantityProblem,
  type PersonalChoice,
} from "./benchmark-display";
import { money } from "./format";

/** Quantity edits belong to exact item evidence; callers load with choiceKey(item). */
export function watchPricing(
  item: FlyerItem,
  need: Need,
  choice: PersonalChoice | null,
) {
  const mode = choice ? choicePricingMode(choice) : "stored";
  const enteredUnit = choice
    ? QUANTITY_UNITS[choice.quantityUnit as keyof typeof QUANTITY_UNITS]
    : null;
  const personal = !!choice && mode !== "stored" && !!enteredUnit;
  const resolved = personal
    ? resolveFlyerPrice({
        item,
        quantity: choice!.quantity,
        quantityUnit: choice!.quantityUnit,
        mode,
        canonicalUnit: enteredUnit!.unit,
        safeStoredQuantity: !storedQuantityProblem(item),
      })
    : null;
  const canonicalUnit = personal ? enteredUnit!.unit : item.calc_unit;
  const canonicalPrice = personal
    ? (resolved?.price ?? null)
    : !storedQuantityProblem(item)
      ? item.calc_unit_price
      : null;
  const factor = canonicalUnit === "per_each" ? 1 : 10;
  const unitLabel =
    canonicalUnit === "per_100g"
      ? "kg"
      : canonicalUnit === "per_100ml"
        ? "L"
        : "each";
  const per =
    canonicalPrice == null
      ? null
      : `${money(canonicalPrice * factor)} ${unitLabel === "each" ? "each" : `per ${unitLabel}`}`;
  const sourceRate = /priced per (\d+(?:\.\d+)?) (kg|g|lbs?|oz|ml|l)\b/i.exec(
    item.calc_basis ?? "",
  );
  const packageQuantity =
    canonicalPrice && item.price
      ? Number((item.price / canonicalPrice / factor).toPrecision(8))
      : null;
  const basis = personal
    ? `${money(item.price ?? 0)} ${mode === "rate" ? "per" : "for"} ${resolved?.quantity || "?"} ${resolved?.unit ?? choice!.quantityUnit}${choice!.assumed ? " (assumed)" : ""}`
    : sourceRate
      ? `${money(item.price ?? 0)} per ${sourceRate[1]} ${sourceRate[2]}`
      : packageQuantity
        ? `${money(item.price!)} for ${packageQuantity} ${unitLabel === "each" ? "items" : unitLabel}`
        : "No reliable package size is available. Open the item to add price details.";
  const normalization =
    packageQuantity && per
      ? `${money(item.price!)} ÷ ${packageQuantity} ${unitLabel === "each" ? "items" : unitLabel} = ${per}`
      : null;
  let amount = need.amount;
  const rate = personal
    ? mode === "rate"
    : /\bpriced per /i.test(item.calc_basis ?? "");
  if (personal && need.unit !== "offer") {
    const unit = QUANTITY_UNITS[need.unit];
    if (unit.unit !== canonicalUnit || canonicalPrice == null || !item.price)
      amount = NaN;
    else {
      amount = (need.amount * unit.factor * canonicalPrice) / item.price;
      if (!rate) amount = Math.ceil(amount - 1e-9);
    }
  }
  const effective = personal
    ? {
        ...item,
        calc_basis: rate
          ? "priced per corrected unit"
          : "corrected package quantity",
      }
    : item;
  const priced = quote(
    effective,
    personal ? { amount, unit: "offer" } : need,
    dateOnly(item.valid_from) ?? dateOnly(item.valid_to) ?? today(),
  );
  return {
    per,
    basis,
    normalization,
    personal,
    assumed: personal && !!choice!.assumed,
    total: priced.cost,
    calculation:
      priced.cost == null
        ? priced.basis
        : `${Number(priced.offers!.toPrecision(8))} ${rate ? "priced units" : "flyer offers"} × ${money(item.price!)} = ${money(priced.cost)}`,
    warnings: priced.warnings.filter(
      (w) => !/shopping day|Sale end date/.test(w),
    ),
  };
}
