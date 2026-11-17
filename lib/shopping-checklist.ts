import type { ListEntry, PlannerState } from "./planner";
import type { Benchmark, FlyerItem } from "./types";
import { displayedPrice, standardBasis, matchKind } from "./benchmark-display";

export interface ChecklistGroup {
  name: string;
  rows: {
    name: string;
    quantity: string;
    store: string;
    checked: boolean;
    details?: string[];
  }[];
}
export function shoppingChecklist(
  state: PlannerState,
  allGroups: boolean,
  includeCompleted: boolean,
  describe?: (entry: ListEntry) => { store: string; details: string[] },
): ChecklistGroup[] {
  return state.lists
    .filter((group) => allGroups || group.id === state.activeList)
    .map((group) => ({
      name: group.name,
      rows: group.entries
        .filter((entry) => includeCompleted || !entry.checked)
        .map((entry) => ({
          name: entry.name,
          quantity: `${entry.amount} ${entry.unit === "offer" ? (entry.deal ? "offer(s)" : "item(s)") : entry.unit}`,
          store: entry.deal?.merchant ?? "",
          checked: entry.checked,
          ...(describe ? describe(entry) : {}),
        })),
    }));
}
const line = (value: string) => value.replace(/\p{Cc}+/gu, " ");
export function checklistText(groups: ChecklistGroup[]): string {
  return [
    "Grocery shopping list",
    ...groups.flatMap((group) => [
      "",
      line(group.name),
      ...group.rows.flatMap((row) => [
        `${row.checked ? "[x]" : "[ ]"} ${line(row.name)} — ${line(row.quantity)}${row.store ? ` · ${line(row.store)}` : ""}`,
        ...(row.details ?? []).map((detail) => `    ${line(detail)}`),
      ]),
    ]),
    "",
    CHECKLIST_FOOTNOTE,
  ].join("\n");
}

export const CHECKLIST_FOOTNOTE =
  "Check store prices and offer terms. Statistics Canada: monthly averages including promotions. Custom: your estimates. Comparisons are calculated.";

/** Shopping essentials, with unit-consistent comparisons and compact provenance. */
export function shoppingProductDetails(
  item: FlyerItem | null,
  benchmark: Benchmark | null,
  availability: string,
  referenceReason = "No reference selected",
): string[] {
  if (!item) return ["Reference: None"];
  const details = [
    `Flyer price: ${item.price_display || (item.price != null ? `$${item.price.toFixed(2)}` : "Not stated")}${item.calc_basis ? ` · ${item.calc_basis}` : ""}${item.price_basis === "manual" ? " (edited)" : ""}`,
  ];
  if (item.valid_to)
    details.push(
      `Expires: ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "short", day: "numeric" }).format(new Date(item.valid_to))}`,
    );
  if (availability) details.push(availability);
  if (!benchmark?.product_id)
    return [...details, `Reference: ${referenceReason}`];
  const b = benchmark,
    basis = standardBasis(b.unit);
  const knownUnit = ["per_100g", "per_100ml", "per_each"].includes(
    b.unit ?? "",
  );
  const valid = (n: number | null): n is number =>
    n != null && Number.isFinite(n) && n > 0;
  const source =
    b.source === "custom" ? "Custom estimate" : "Statistics Canada";
  const provenance = [
    b.geography,
    b.reference_month || "Undated",
    b.source === "custom" ? "approximate" : `${b.confidence} confidence`,
    b.source !== "custom" && matchKind(b) === "approximate"
      ? "approximate match"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  details.push(
    `Reference: ${source}${knownUnit && valid(b.benchmark_price) ? ` · ${displayedPrice(b.benchmark_price, basis)}` : ""} · ${provenance}`,
  );
  if (knownUnit && valid(b.benchmark_price) && valid(b.flyer_price)) {
    const difference = b.flyer_price - b.benchmark_price;
    const percent = (difference / b.benchmark_price) * 100;
    details.push(
      `Comparison: ${Math.abs(percent).toFixed(1)}% ${difference < 0 ? "below" : difference > 0 ? "above" : "equal to"} reference · ${displayedPrice(Math.abs(difference), basis)} ${difference < 0 ? "less" : difference > 0 ? "more" : "difference"} · flyer ${displayedPrice(b.flyer_price, basis)}`,
    );
  } else
    details.push(
      `Comparison unavailable: ${b.reason || "No compatible price or quantity"}`,
    );
  const notes = [
    b.stale ? "Older reference data" : "",
    b.conditional ? "Conditional offer" : "",
    b.basis?.startsWith("Assumed") ? "Assumed pricing unit" : "",
    b.quality_flags?.length ? "Source quality caveat" : "",
  ].filter(Boolean);
  if (notes.length) details.push(notes.join(" · "));
  return details;
}
export function checklistMailto(groups: ChecklistGroup[]): string | null {
  const url = `mailto:?subject=${encodeURIComponent("Grocery shopping list")}&body=${encodeURIComponent(checklistText(groups))}`;
  // Email-client URL limits vary. Offer the complete text rather than silently truncating.
  return url.length <= 1800 ? url : null;
}
