import type { FlyerItem } from "./types";
import { coreTokens } from "./similar";
import {
  QUANTITY_UNITS,
  standardBasis,
  storedQuantityProblem,
} from "./benchmark-display";

export const PLAN_UNITS = {
  offer: "Flyer offer(s)",
  kg: "kg",
  g: "g",
  lb: "lb",
  L: "L",
  mL: "mL",
  each: "item(s)",
  dozen: "dozen",
} as const;
export type PlanUnit = keyof typeof PLAN_UNITS;
export interface Need {
  amount: number;
  unit: PlanUnit;
}
export interface ListEntry extends Need {
  id: string;
  name: string;
  query: string;
  checked: boolean;
  deal: FlyerItem | null;
}
export interface ShoppingList {
  id: string;
  name: string;
  shoppingDay: string;
  entries: ListEntry[];
}
export interface PriceWatch {
  id: string;
  query: string;
  kind: "product" | "brand" | "category";
  store: string;
  unit: PlanUnit;
  target: number | null;
  percentOff: number | null;
  group: string;
  paused: boolean;
  snoozeUntil: string;
}
export interface PlannerState {
  version: 1;
  activeList: string;
  lists: ShoppingList[];
  watches: PriceWatch[];
}
export const EMPTY_PLAN: PlannerState = {
  version: 1,
  activeList: "weekly",
  lists: [
    { id: "weekly", name: "Weekly groceries", shoppingDay: "", entries: [] },
  ],
  watches: [],
};
export const PLANNER_KEY = "flyer:shopping-plan:v1";
export function snapshot(item: FlyerItem): FlyerItem {
  const {
    comparison_group: _group,
    items_fetched_at: _fetched,
    ...source
  } = item;
  return { ...source, benchmark: null };
}
export function newId(): string {
  return (
    crypto.randomUUID?.() ??
    [...crypto.getRandomValues(new Uint8Array(16))]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
  );
}
export function dateOnly(value: string | null): string | null {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function isDay(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T12:00:00Z`)) &&
    new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value
  );
}
export function validAmount(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= 10000;
}
function text(x: unknown, max = 100): x is string {
  return typeof x === "string" && x.length <= max;
}
function dealValid(d: unknown): d is FlyerItem {
  if (!d || typeof d !== "object") return false;
  const i = d as FlyerItem;
  return (
    Number.isSafeInteger(i.item_id) &&
    i.item_id > 0 &&
    text(i.name, 1000) &&
    text(i.merchant, 200) &&
    (i.price === null || (Number.isFinite(i.price) && i.price >= 0)) &&
    (i.original_price === null ||
      (Number.isFinite(i.original_price) && i.original_price >= 0)) &&
    (i.calc_unit_price === null ||
      (Number.isFinite(i.calc_unit_price) && i.calc_unit_price > 0)) &&
    text(i.category) &&
    ["per_100g", "per_100ml", "per_each", null].includes(i.calc_unit) &&
    [i.valid_from, i.valid_to].every(
      (v) =>
        v === null ||
        (typeof v === "string" &&
          v.length <= 50 &&
          Number.isFinite(Date.parse(v))),
    )
  );
}
export function parsePlan(raw: string): PlannerState {
  if (raw.length > 3_000_000) throw new Error("The saved plan is too large.");
  const p = JSON.parse(raw) as PlannerState;
  if (
    !p ||
    p.version !== 1 ||
    !Array.isArray(p.lists) ||
    p.lists.length < 1 ||
    p.lists.length > 20 ||
    !Array.isArray(p.watches) ||
    p.watches.length > 100 ||
    !text(p.activeList)
  )
    throw new Error("The saved plan has an unsupported format.");
  const ids = new Set<string>();
  for (const l of p.lists) {
    if (
      !l ||
      !text(l.id) ||
      ids.has(l.id) ||
      !text(l.name) ||
      !l.name.trim() ||
      !(l.shoppingDay === "" || isDay(l.shoppingDay)) ||
      !Array.isArray(l.entries) ||
      l.entries.length > 200
    )
      throw new Error("A saved list is invalid.");
    ids.add(l.id);
    const entries = new Set<string>();
    for (const e of l.entries) {
      if (
        !e ||
        !text(e.id) ||
        entries.has(e.id) ||
        !text(e.name, 1000) ||
        !text(e.query) ||
        !validAmount(e.amount) ||
        !Object.hasOwn(PLAN_UNITS, e.unit) ||
        typeof e.checked !== "boolean" ||
        !(e.deal === null || dealValid(e.deal))
      )
        throw new Error("A saved list item is invalid.");
      entries.add(e.id);
    }
  }
  if (!ids.has(p.activeList)) throw new Error("The selected list is missing.");
  const watches = new Set<string>();
  for (const w of p.watches) {
    if (
      !w ||
      !text(w.id) ||
      watches.has(w.id) ||
      !text(w.query) ||
      !w.query.trim() ||
      !["product", "brand", "category"].includes(w.kind) ||
      !text(w.store, 200) ||
      !text(w.group) ||
      !Object.hasOwn(PLAN_UNITS, w.unit) ||
      !(w.target === null || validAmount(w.target)) ||
      !(w.percentOff === null || (w.percentOff > 0 && w.percentOff <= 100)) ||
      typeof w.paused !== "boolean" ||
      !(w.snoozeUntil === "" || isDay(w.snoozeUntil))
    )
      throw new Error("A saved price watch is invalid.");
    watches.add(w.id);
  }
  return p;
}
export function addDeal(p: PlannerState, item: FlyerItem): PlannerState {
  const list = p.lists.find((l) => l.id === p.activeList)!;
  const existing = list.entries.find(
    (e) => e.deal?.item_id === item.item_id && e.unit === "offer" && !e.checked,
  );
  const entries = existing
    ? list.entries.map((e) =>
        e === existing ? { ...e, amount: Math.min(10000, e.amount + 1) } : e,
      )
    : [
        ...list.entries,
        {
          id: newId(),
          name: item.name || "Unnamed flyer item",
          query: (
            coreTokens(item.name).slice(0, 8).join(" ") || item.name
          ).slice(0, 100),
          amount: 1,
          unit: "offer" as const,
          checked: false,
          deal: snapshot(item),
        },
      ];
  return {
    ...p,
    lists: p.lists.map((l) => (l.id === list.id ? { ...l, entries } : l)),
  };
}
export function watchDeal(p: PlannerState, item: FlyerItem): PlannerState {
  const query = (item.brand?.trim() || item.name?.trim() || "").slice(0, 100);
  if (!query || p.watches.some((w) => w.query === query && !w.store)) return p;
  return {
    ...p,
    watches: [
      ...p.watches,
      {
        id: newId(),
        query,
        kind: item.brand ? "brand" : "product",
        store: "",
        unit: "offer",
        target: null,
        percentOff: null,
        group: "From my flyers",
        paused: false,
        snoozeUntil: "",
      },
    ],
  };
}
export function offerText(i: FlyerItem): string {
  return [
    i.name,
    i.description,
    i.pre_price_text,
    i.post_price_text,
    i.sale_story,
  ]
    .filter(Boolean)
    .join(" ");
}
export function percentOff(i: FlyerItem): number | null {
  return i.price != null &&
    i.original_price != null &&
    i.original_price > i.price &&
    i.price > 0
    ? (100 * (i.original_price - i.price)) / i.original_price
    : null;
}
/** Canonical quantity covered by the stated price, parsed from the ingest's explicit evidence. */
function offerCapacity(i: FlyerItem): number | null {
  const basis = i.calc_basis ?? "";
  const group = Number(/^(\d+)-for-price;/.exec(basis)?.[1] ?? 1);
  const units: Record<string, { unit: string; factor: number }> = {
    ...QUANTITY_UNITS,
    l: QUANTITY_UNITS.L,
    ml: QUANTITY_UNITS.mL,
    lbs: QUANTITY_UNITS.lb,
    litre: QUANTITY_UNITS.L,
    litres: QUANTITY_UNITS.L,
    liter: QUANTITY_UNITS.L,
    liters: QUANTITY_UNITS.L,
    floz: { unit: "per_100ml", factor: 0.295735295625 },
    oz: { unit: "per_100g", factor: 0.28349523125 },
  };
  const size = /package size '([^']+)'/.exec(basis)?.[1];
  const sized = size
    ? /^(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|kg|g|lbs?|oz|ml|litres?|liters?|l)$/i.exec(
        size,
      )
    : null;
  const rate =
    /priced per (\d+(?:\.\d+)?) (floz|kg|g|lbs?|oz|ml|litres?|liters?|l)\b/i.exec(
      basis,
    );
  if (sized || rate) {
    const u =
      units[(sized?.[3] ?? rate![2]).toLowerCase().replace(/[.\s]/g, "")];
    const n = sized
      ? Number(sized[1] ?? 1) * Number(sized[2])
      : Number(rate![1]);
    return u?.unit === i.calc_unit ? n * u.factor * group : null;
  }
  if (i.calc_unit === "per_each") {
    const count = /count '(\d+)\s*(?:pk|packs?|ct|count|pcs?|pieces?)'/i.exec(
      basis,
    );
    if (count) return Number(count[1]) * group;
    if (/\bdozen\b/i.test(basis)) return 12 * group;
    if (/priced each/.test(basis)) return group;
  }
  return null;
}
export function pricePer(i: FlyerItem, unit: PlanUnit): number | null {
  if (unit === "offer") return i.price != null && i.price > 0 ? i.price : null;
  const u = QUANTITY_UNITS[unit];
  return !storedQuantityProblem(i) &&
    i.calc_unit === u.unit &&
    i.calc_unit_price != null
    ? (offerCapacity(i) && i.price
        ? i.price / offerCapacity(i)!
        : i.calc_unit_price) * u.factor
    : null;
}
export function offerWarnings(i: FlyerItem, day = today()): string[] {
  const out: string[] = [];
  const end = dateOnly(i.valid_to),
    start = dateOnly(i.valid_from);
  if (end && end < day) out.push(`Sale ends ${end}, before your shopping day`);
  if (start && start > day)
    out.push(`Sale starts ${start}, after your shopping day`);
  if (!end) out.push("Sale end date unavailable");
  if (
    /\b(?:buy\b.*\bget|bogo|spend|coupon|members?|loyalty|minimum|when you|with purchase|with.*card)\b/i.test(
      offerText(i),
    )
  )
    out.push("Conditional deal: check the flyer terms");
  return out;
}
export interface Quote {
  cost: number | null;
  savings: number | null;
  offers: number | null;
  warnings: string[];
  basis: string;
}
export function quote(i: FlyerItem, need: Need, day = today()): Quote {
  const warnings = offerWarnings(i, day);
  const fail = (why: string): Quote => ({
    cost: null,
    savings: null,
    offers: null,
    warnings: [...warnings, why],
    basis: why,
  });
  if (!validAmount(need.amount)) return fail("Enter a positive quantity");
  if (!(i.price != null && i.price > 0)) return fail("No usable flyer price");
  if (warnings.some((w) => w.startsWith("Conditional")))
    return fail("Price needs the retailer’s conditions checked");
  const per = pricePer(i, need.unit);
  if (per == null) return fail("No compatible, reliable unit price");
  const rate = /\bpriced per /i.test(i.calc_basis ?? "");
  const groups = /^\s*(\d+)\s*\//.exec(i.pre_price_text ?? "");
  const unsupportedMulti = /\b\d+\s+for\s+\$?\d|\bbuy\s+\d/i.test(offerText(i));
  if (unsupportedMulti && !groups) return fail("Multi-buy terms need review");
  let offers =
    need.unit === "offer"
      ? need.amount
      : rate
        ? (need.amount * per) / i.price
        : Math.ceil((need.amount * per) / i.price - 1e-9);
  if (!rate && need.unit === "offer" && !Number.isInteger(offers))
    return fail("Use a whole number of flyer offers");
  if (!Number.isFinite(offers) || offers <= 0)
    return fail("Quantity could not be calculated");
  const limit = /\blimite?(?:\s+(?:of|de))?\s*:?\s*(\d+)\b/i.exec(offerText(i));
  const packsPerOffer = groups ? Number(groups[1]) : 1;
  if (limit && offers * packsPerOffer > Number(limit[1]))
    return fail(`Flyer limit ${limit[1]} exceeded`);
  if (
    warnings.some(
      (w) =>
        w.includes("before your shopping day") ||
        w.includes("after your shopping day"),
    )
  )
    return fail("Offer unavailable on the shopping day");
  offers = Math.round(offers * 1e8) / 1e8;
  const cost = Math.round(offers * i.price * 100) / 100;
  if (!Number.isSafeInteger(Math.round(cost * 100)))
    return fail("Price is outside the supported calculation range");
  const saving =
    i.original_price != null && i.original_price > i.price
      ? Math.round(offers * (i.original_price - i.price) * 100) / 100
      : null;
  return {
    cost,
    savings: saving,
    offers,
    warnings,
    basis: `${offers} × ${i.price.toFixed(2)} flyer offer${offers === 1 ? "" : "s"}${groups ? ` (${packsPerOffer} items per offer)` : ""}${rate ? " (priced by quantity)" : ""}`,
  };
}
export function unitLabel(i: FlyerItem): string | null {
  if (storedQuantityProblem(i) || i.calc_unit_price == null) return null;
  const b = standardBasis(i.calc_unit);
  const unit =
    i.calc_unit === "per_100g"
      ? "kg"
      : i.calc_unit === "per_100ml"
        ? "L"
        : "each";
  return `$${pricePer(i, unit)!.toFixed(2)} ${b.label} (calculated)`;
}
/** Compare alternative package sizes against the quantity originally requested. */
export function comparisonNeed(e: ListEntry): Need {
  const i = e.deal;
  if (
    e.unit !== "offer" ||
    !i ||
    storedQuantityProblem(i) ||
    !i.price ||
    !i.calc_unit_price
  )
    return { amount: e.amount, unit: e.unit };
  const unit =
    i.calc_unit === "per_100g"
      ? "kg"
      : i.calc_unit === "per_100ml"
        ? "L"
        : "each";
  const factor = unit === "each" ? 1 : 10;
  return {
    amount:
      (e.amount * (offerCapacity(i) ?? i.price / i.calc_unit_price)) / factor,
    unit,
  };
}
export function combinedLimitExceeded(
  picks: { item: FlyerItem; offers: number | null }[],
): boolean {
  const counts = new Map<number, number>();
  for (const p of picks) {
    const packs = Number(
      /^\s*(\d+)\s*\//.exec(p.item.pre_price_text ?? "")?.[1] ?? 1,
    );
    counts.set(
      p.item.item_id,
      (counts.get(p.item.item_id) ?? 0) + (p.offers ?? 0) * packs,
    );
  }
  return picks.some((p) => {
    const limit = /\blimite?(?:\s+(?:of|de))?\s*:?\s*(\d+)\b/i.exec(
      offerText(p.item),
    );
    return limit ? (counts.get(p.item.item_id) ?? 0) > Number(limit[1]) : false;
  });
}
export function watchMatches(
  w: PriceWatch,
  i: FlyerItem,
  day = today(),
): boolean {
  if (w.paused || (w.snoozeUntil && w.snoozeUntil > day)) return false;
  const per = pricePer(i, w.unit),
    off = percentOff(i);
  if (
    per == null ||
    (dateOnly(i.valid_to) != null && dateOnly(i.valid_to)! < day)
  )
    return false;
  if (w.target != null && (per == null || per > w.target)) return false;
  if (w.percentOff != null && (off == null || off < w.percentOff)) return false;
  const starts = dateOnly(i.valid_from);
  if (
    quote(
      i,
      { amount: 1, unit: "offer" },
      starts && starts > day ? starts : day,
    ).cost == null
  )
    return false;
  return !offerWarnings(i, day).some((s) => s.startsWith("Conditional"));
}
export function basketOptions(
  entries: ListEntry[],
  options: Record<string, FlyerItem[]>,
  day: string,
) {
  const needs = entries.filter((e) => !e.checked);
  const perEntry = needs.map((e) => {
    const need = comparisonNeed(e);
    const all = [...(e.deal ? [e.deal] : []), ...(options[e.id] ?? [])];
    const unique = [...new Map(all.map((i) => [i.item_id, i])).values()];
    return {
      entry: e,
      quotes: unique
        .filter((item) =>
          e.deal && need.unit === "offer"
            ? item.item_id === e.deal.item_id
            : true,
        )
        .map((item) => ({ item, ...quote(item, need, day) }))
        .filter((q) => q.cost != null)
        .sort((a, b) => a.cost! - b.cost!),
    };
  });
  let complete = needs.length > 0 && perEntry.every((e) => e.quotes.length);
  let split = complete
    ? perEntry.map((e) => ({ entryId: e.entry.id, ...e.quotes[0] }))
    : [];
  if (combinedLimitExceeded(split)) {
    complete = false;
    split = [];
  }
  const stores = new Set(
    perEntry.flatMap((e) => e.quotes.map((q) => q.item.merchant)),
  );
  const single = [...stores]
    .flatMap((store) => {
      const picks = perEntry.map((e) =>
        e.quotes.find((q) => q.item.merchant === store),
      );
      return picks.length &&
        picks.every(Boolean) &&
        !combinedLimitExceeded(
          picks.filter((p): p is NonNullable<typeof p> => p != null),
        )
        ? [{ store, total: picks.reduce((n, p) => n + p!.cost!, 0) }]
        : [];
    })
    .sort((a, b) => a.total - b.total);
  return {
    complete,
    split,
    splitTotal: split.reduce((n, p) => n + p.cost!, 0),
    single,
  };
}

export function createWatchDraft(): PriceWatch {
  return {
    id: "",
    query: "",
    kind: "product",
    store: "",
    unit: "offer",
    target: null,
    percentOff: null,
    group: "",
    paused: false,
    snoozeUntil: "",
  };
}
