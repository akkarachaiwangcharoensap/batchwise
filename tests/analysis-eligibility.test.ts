import { test } from "node:test";
import assert from "node:assert/strict";
import { analysisIneligibility } from "../lib/analysis-eligibility";

const current = Date.parse("2026-11-20T12:00:00Z");
const active = {
  category: "produce",
  valid_from: "2026-11-20T11:00:00Z",
  valid_to: "2026-11-20T13:00:00Z",
  flyer_valid_from: "2026-11-20 11:00:00",
  flyer_valid_to: "2026-11-20 13:00:00",
};
test("analysis requires a supported category and active offer and parent flyer", () => {
  assert.equal(analysisIneligibility(active, current), null);
  for (const category of [
    "produce",
    "meat",
    "seafood",
    "dairy_eggs",
    "canned_jarred",
  ]) {
    assert.equal(analysisIneligibility({ ...active, category }, current), null);
    assert.ok(
      analysisIneligibility(
        { ...active, category, flyer_valid_to: "2000-01-01" },
        current,
      ),
    );
  }
  for (const category of [
    "bakery",
    "pantry",
    "general_merchandise",
    "uncategorized",
    "",
  ]) {
    assert.match(
      analysisIneligibility({ ...active, category }, current)!,
      /isn’t included/,
    );
  }
  for (const field of ["valid_from", "flyer_valid_from"] as const) {
    for (const value of ["2026-11-20T12:00:01Z", "invalid", null]) {
      assert.match(
        analysisIneligibility({ ...active, [field]: value }, current)!,
        /active/,
      );
    }
  }
  for (const field of ["valid_to", "flyer_valid_to"] as const) {
    for (const value of ["2026-11-20T11:59:59Z", "invalid", null]) {
      assert.match(
        analysisIneligibility({ ...active, [field]: value }, current)!,
        /active/,
      );
    }
  }
});
test("eligibility uses exact instants and respects timezone offsets", () => {
  assert.equal(
    analysisIneligibility(
      {
        ...active,
        flyer_valid_from: "2026-11-20T07:00:00-05:00",
        flyer_valid_to: "2026-11-20T07:00:00-05:00",
        valid_from: "2026-11-20T12:00:00Z",
        valid_to: "2026-11-20T12:00:00Z",
      },
      current,
    ),
    null,
  );
  assert.ok(analysisIneligibility(active, current + 3600001));
  assert.ok(
    analysisIneligibility({ ...active, flyer_valid_to: "2026-11-31" }, current),
  );
});
