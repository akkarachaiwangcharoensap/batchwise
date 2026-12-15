import { emailDraftLink } from "./email-draft";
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
    emailPrice?: string;
  }[];
}
export function shoppingChecklist(
  state: PlannerState,
  allGroups: boolean,
  includeCompleted: boolean,
  describe?: (entry: ListEntry) => {
    store: string;
    details: string[];
    emailPrice?: string;
  },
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
export function checklistMailto(groups: ChecklistGroup[]): string {
  return emailDraftLink("Grocery shopping list", shoppingEmail(groups).text);
}

/** Email is store-first; keep separate entries and their original quantities. */
export function shoppingEmail(groups: ChecklistGroup[]) {
  type EmailRow = ChecklistGroup["rows"][number] & { group: string };
  const stores = new Map<string, { name: string; rows: EmailRow[] }>();
  const multipleGroups = groups.filter((group) => group.rows.length).length > 1;
  for (const group of groups) {
    for (const row of group.rows) {
      const name = line(row.store)
        .normalize("NFKC")
        .replace(/\s+/g, " ")
        .trim();
      const key = name.toLocaleLowerCase("en-CA");
      if (!stores.has(key)) stores.set(key, { name, rows: [] });
      stores
        .get(key)!
        .rows.push({ ...row, group: multipleGroups ? line(group.name) : "" });
    }
  }
  const sections = [...stores.values()].sort((a, b) =>
    !a.name
      ? 1
      : !b.name
        ? -1
        : a.name.localeCompare(b.name, "en-CA", {
            sensitivity: "base",
            numeric: true,
          }),
  );
  const count = sections.reduce(
    (total, section) => total + section.rows.length,
    0,
  );
  const context = groups.filter((group) => group.rows.length);
  const heading =
    context.length === 1
      ? line(context[0].name)
      : `${count} ${count === 1 ? "item" : "items"}`;
  const escape = (value: string) =>
    line(value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char]!,
    );
  const plain = ["🛒 Grocery shopping list", heading, ""];
  const html = [
    '<div style="font-family:Arial,sans-serif;font-size:18px;line-height:1.6;max-width:600px;overflow-wrap:anywhere">',
    '<p style="font-size:22px;margin:0 0 8px"><strong>🛒 Grocery shopping list</strong></p>',
    `<p style="font-size:18px;margin:0 0 24px">${escape(heading)}</p>`,
  ];
  for (const section of sections) {
    const title = section.name ? `🏪 ${section.name}` : "📝 Choose a store";
    plain.push(title, "");
    html.push(
      `<h2 style="font-size:22px;line-height:1.4;margin:24px 0 16px"><strong>${escape(title)}</strong></h2>`,
    );
    for (const row of section.rows) {
      const marker = row.checked ? "☑" : "☐";
      const quantity = line(row.quantity)
        .replace(/offer\(s\)/g, "offers")
        .replace(/item\(s\)/g, "items")
        .replace(/^1 offers$/, "1 offer")
        .replace(/^1 items$/, "1 item");
      const suffix = `${quantity}${row.group ? ` · ${line(row.group)}` : ""}`;
      plain.push(`${marker} ${line(row.name)}`, `Qty: ${suffix}`);
      html.push(
        `<p style="font-size:18px;line-height:1.6;margin:0 0 24px">${marker} <strong>${escape(row.name)}</strong><br>Qty: ${escape(suffix)}`,
      );
      const details = (row.details ?? []).map(line);
      const price =
        row.emailPrice ??
        details
          .find((detail) => detail.startsWith("Flyer price: "))
          ?.slice("Flyer price: ".length);
      const expires = details
        .find((detail) => detail.startsWith("Expires: "))
        ?.slice("Expires: ".length);
      if (price) {
        plain.push(`💵 ${line(price)}`);
        html.push(`<br>💵 <strong>${escape(price)}</strong>`);
      }
      if (expires) {
        plain.push(`📅 Ends ${expires}`);
        html.push(`<br>📅 Ends ${escape(expires)}`);
      }
      const availability = details.some((detail) =>
        detail.includes("Expired offer"),
      )
        ? "Expired offer"
        : details.some((detail) => detail.includes("Upcoming offer"))
          ? "Upcoming offer"
          : "";
      if (availability) {
        plain.push(`⚠️ ${availability}`);
        html.push(`<br>⚠️ ${escape(availability)}`);
      }
      plain.push("");
      html.push("</p>");
    }
  }
  const note = "Check prices and offer terms in store.";
  plain.push(note);
  html.push(
    `<p style="font-size:16px;margin:24px 0 0">${escape(note)}</p></div>`,
  );
  return { text: plain.join("\r\n"), html: html.join("") };
}
