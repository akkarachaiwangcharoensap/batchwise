import test from "node:test";
import assert from "node:assert/strict";
import { statscanProductUrl } from "../lib/statscan-link";

test("StatCan reference links select the actual source product and geography members", () => {
  const url = new URL(statscanProductUrl("21", "6"));
  assert.equal(url.hostname, "www150.statcan.gc.ca");
  assert.equal(url.searchParams.get("pid"), "1810024501");
  assert.equal(url.searchParams.get("pickMembers[1]"), "2.21");
  assert.equal(url.searchParams.get("pickMembers[0]"), "1.6");
  const invalid = new URL(statscanProductUrl("custom:21", "ON"));
  assert.equal(invalid.searchParams.has("pickMembers[1]"), false);
  assert.equal(invalid.searchParams.has("pickMembers[0]"), false);
});
