import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { CATEGORIES } from "../lib/categories";
import { CATEGORY_ART, categoryArtSrc } from "../lib/category-art";

test("every source category has a local illustration and All stays separate", () => {
  assert.deepEqual(
    Object.keys(CATEGORY_ART).sort(),
    CATEGORIES.map(({ key }) => key).sort(),
  );
  for (const { key } of CATEGORIES) {
    const src = categoryArtSrc(key);
    assert.ok(fs.existsSync(path.join(process.cwd(), "public", src)));
    assert.match(src, /^\/illustrations\/categories\/[a-z_]+\.svg$/);
  }
  assert.equal(categoryArtSrc("all"), "/illustrations/categories/all.svg");
  assert.ok(
    fs.existsSync(path.join(process.cwd(), "public", categoryArtSrc("all"))),
  );
});

test("unknown category values use neutral artwork without interpolating a request path", () => {
  for (const value of [
    "",
    "unknown",
    "__proto__",
    "constructor",
    "../../private",
    "https://example.com/art.svg",
  ])
    assert.equal(
      categoryArtSrc(value),
      "/illustrations/categories/uncategorized.svg",
    );
});

test("illustrations are self-contained static SVGs within the agreed payload budgets", () => {
  const root = path.resolve("public/illustrations");
  let categoryBytes = 0;
  let totalBytes = 0;
  for (const folder of ["categories", "scenes"]) {
    const files = fs.readdirSync(path.join(root, folder));
    assert.equal(files.length, folder === "categories" ? 18 : 4);
    for (const file of files) {
      assert.match(file, /^[a-z_]+\.svg$/);
      const svg = fs.readFileSync(path.join(root, folder, file));
      const text = svg.toString("utf8");
      assert.match(text, /viewBox="0 0 (96 96|240 180)"/);
      assert.doesNotMatch(
        text,
        /<(script|foreignObject|image|text|animate|set)\b|\bon\w+\s*=|\bhref\s*=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i,
      );
      const bytes = gzipSync(svg).byteLength;
      if (folder === "categories") {
        assert.ok(
          bytes <= 3000,
          `${file} exceeds the individual category budget`,
        );
        categoryBytes += bytes;
      }
      totalBytes += bytes;
    }
  }
  assert.ok(categoryBytes <= 40000);
  assert.ok(totalBytes <= 60000);
});
