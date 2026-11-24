import { test } from "node:test";
import assert from "node:assert/strict";
import { groupStorageSize, storageShare } from "../lib/group-storage";

test("group storage allocates shared bytes by retained records, not original processed counts", () => {
  const bytes = 8 * 1024 ** 2;
  assert.equal(storageShare(25, 100, bytes), 2 * 1024 ** 2);
  assert.equal(storageShare(75, 100, bytes), 6 * 1024 ** 2);
  assert.equal(storageShare(100, 100, bytes), bytes);
  assert.equal(storageShare(0, undefined, null), 0);
});

test("unknown and inconsistent group measurements stay unavailable", () => {
  for (const args of [
    [undefined, 100, 1000],
    [1, undefined, 1000],
    [1, 100, null],
    [1, 0, 1000],
    [101, 100, 1000],
    [-1, 100, 1000],
    [1, 100, -1000],
    [NaN, 100, 1000],
    [1, Infinity, 1000],
    [1, 100, Infinity],
  ] as const)
    assert.equal(storageShare(args[0], args[1], args[2]), null);
});

test("group sizes keep MB/GB units and distinguish empty, tiny and unknown sizes", () => {
  assert.equal(groupStorageSize(null), "Unavailable");
  assert.equal(groupStorageSize(0), "0 MB");
  assert.equal(groupStorageSize(1), "<0.01 MB");
  assert.equal(groupStorageSize(1024 ** 2), "1.00 MB");
  assert.equal(groupStorageSize(1.5 * 1024 ** 3), "1.50 GB");
});
