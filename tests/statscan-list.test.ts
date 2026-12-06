import test from "node:test";
import assert from "node:assert/strict";
import { parseStatscanSelection } from "../lib/statscan-selection";
import {
  statscanListText,
  statscanReferenceRows,
  statscanListMailto,
} from "../lib/statscan-list";
import type { StatscanReferenceList } from "../lib/statscan-types";

const list: StatscanReferenceList = {
  geography: {
    geography_id: "6",
    original_label: "Ontario",
    kind: "province",
    province_code: "ON",
  },
  source: {
    generation: "test",
    firstMonth: "2026-01",
    latestMonth: "2026-09",
    observations: 1,
    releaseDate: null,
    importedAt: "2026-10-01",
  },
  entries: [
    {
      product_id: "1",
      product: {
        product_id: "1",
        original_label: "Milk & chèvre, 2 L",
        display_name: "Milk",
        canonical_unit: "per_100ml",
        unit_quantity: 20,
        source_unit: "l",
        category: "dairy_eggs",
        member_notes: "Check the package type.",
      },
      latest: {
        month: "2026-09",
        value: 5,
        canonical_price: 0.25,
        comparable: 1,
        status: "E",
        symbol: "",
        terminated: "",
        reason: "",
        vector: "v1",
        coordinate: "6.1",
      },
      newest: null,
    },
  ],
};
test("offline reference text retains published and calculated bases, quality, provenance and Unicode", () => {
  const text = statscanListText(list);
  assert.match(text, /Milk & chèvre, 2 L — \$5.00 per 2 L/);
  assert.match(text, /\$2.50 per L calculated/);
  for (const content of [
    "Milk & chèvre",
    "September 2026",
    "Ontario",
    "E (use with caution)",
    "18-10-0245-01",
    "Open Licence",
    "endorsement",
    "include sales and promotions",
  ])
    assert.ok(text.includes(content), content);
  assert.doesNotMatch(text, /Imported:|Source members:|Check the package type/);
  const pinned = statscanListText({ ...list, month: "2026-09" });
  assert.match(pinned, /Ontario · September 2026 · CAD/);
  assert.equal(pinned.match(/September 2026/g)?.length, 1);
  const draft = new URL(statscanListMailto(text));
  assert.equal(draft.protocol, "mailto:");
  assert.equal(draft.pathname, "");
  assert.equal(
    draft.searchParams.get("subject"),
    "Statistics Canada shopping references",
  );
  assert.equal(draft.searchParams.get("body"), text);
  const long = text.repeat(20);
  assert.equal(
    new URL(statscanListMailto(long)).searchParams.get("body"),
    long,
  );
});
test("shopping cards keep readable product notes and omit numeric note references", () => {
  assert.equal(statscanReferenceRows(list)[0].note, "Check the package type.");
  const numbered = structuredClone(list);
  numbered.entries[0].product!.member_notes = "3, 5";
  assert.equal(statscanReferenceRows(numbered)[0].note, "");
});

test("unusable and unknown-unit observations cannot become shopping prices", () => {
  const withheld = structuredClone(list);
  withheld.entries[0].latest!.status = "x";
  let text = statscanListText(withheld);
  assert.match(text, /Price unavailable/);
  assert.doesNotMatch(text, /\$5.00|\$2.50/);
  const unknown = structuredClone(list);
  unknown.entries[0].product!.unit_quantity = null;
  assert.doesNotMatch(statscanListText(unknown), /\$5.00|\$2.50/);
  withheld.entries[0].product = null;
  text = statscanListText(withheld);
  assert.match(text, /Unavailable product 1/);
  assert.doesNotMatch(text, /\$5.00|\$2.50/);
});
test("selections validate source members, uniqueness and the saved-data bound", () => {
  assert.deepEqual(parseStatscanSelection(null), []);
  assert.deepEqual(parseStatscanSelection('["2","1"]'), ["2", "1"]);
  for (const value of [
    '["1","1"]',
    "[1]",
    '["0"]',
    '["-1"]',
    '["1234567890123"]',
    "{}",
    "null",
  ])
    assert.throws(() => parseStatscanSelection(value));
});
