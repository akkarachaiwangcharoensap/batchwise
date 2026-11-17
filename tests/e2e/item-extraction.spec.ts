import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CATEGORY_KEY_SQL } from "../../lib/category-overrides";

for (const width of [390, 1280])
  test(`item extraction origin, proposal and timestamps are clear at ${width}px`, async ({
    page,
  }) => {
    const directory = "/tmp/flyer-web-e2e";
    const db = new Database(path.join(directory, "flyers.db"), {
      readonly: true,
    });
    const item = db
      .prepare(
        `SELECT i.name,i.price,i.content_hash,${CATEGORY_KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=1`,
      )
      .get() as {
      name: string;
      price: number;
      content_hash: string;
      key: string;
    };
    db.close();
    const root = path.join(directory, "state", "enrichment", "item-history");
    fs.mkdirSync(root, { recursive: true });
    const file = path.join(
      root,
      createHash("sha256").update(item.key).digest("hex") + ".json",
    );
    const at = "2026-11-17T12:34:56Z";
    fs.writeFileSync(
      file,
      JSON.stringify({
        identity: item.key,
        source_hash: item.content_hash,
        source_price: item.price,
        stage: "validation",
        outcome: "succeeded",
        updated_at: at,
        events: [
          { at, stage: "ocr", outcome: "succeeded" },
          { at, stage: "llm", outcome: "succeeded" },
          {
            at,
            stage: "validation",
            outcome: "succeeded",
            message: "1 validation issue; review required.",
          },
        ],
        result: {
          status: "needs_review",
          extracted_at: at,
          fields: {
            product: item.name,
            category: "produce",
            price_text: "$999",
            quantity_text: "1 kg",
            conditions: [],
          },
          issues: ["Price disagrees with source."],
        },
      }),
    );
    const seed = path.join(directory, "item-categories.json");
    const original = fs.existsSync(seed) ? fs.readFileSync(seed) : null;
    try {
      fs.writeFileSync(
        seed,
        JSON.stringify({
          version: 1,
          entries: [{ key: item.key, category: "bakery", updated_at: at }],
          history: [{ key: item.key, at, category: "bakery" }],
        }),
      );
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?q=${encodeURIComponent(item.name)}`);
      const tile = page.locator(".tile").filter({
        has: page.locator(
          'a.tile__link[href="/item/1"], a.tile__link[href^="/item/1?"]',
        ),
      });
      await expect(
        tile.getByText("Manual category", { exact: true }),
      ).toBeVisible();
      await expect(
        tile.getByText("OCR/LLM · Flagged", { exact: true }),
      ).toBeVisible();
      const manualColor = await tile
        .locator(".origin-badge--manual")
        .evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(
        await tile
          .locator(".origin-badge--automatic")
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      ).not.toBe(manualColor);
      await tile.locator("a.tile__link").click();
      const history = page.getByRole("region", {
        name: "Data origin & extraction history",
      });
      await expect(history).toContainText("can be inaccurate or wrong");
      await expect(history).toContainText(
        "Extraction succeeded with validation issues",
      );
      const events = history.getByRole("list", {
        name: "Item extraction and manual edit history",
      });
      await expect(events).toContainText("OCR/LLM");
      await expect(events).toContainText("Manual category saved: bakery");
      await expect(events.locator(`time[datetime="${at}"]`)).toHaveCount(4);
      await history
        .getByText("View extracted proposal", { exact: true })
        .click();
      await expect(history).toContainText("$999");
      await expect(history).toContainText("Price disagrees with source.");
      await expect(history).toContainText("Not applied automatically");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.screenshot({
        path: `test-results/item-extraction-${width}.png`,
        fullPage: true,
      });
      await page
        .getByRole("link", { name: "Back", exact: false })
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp("q="));
    } finally {
      fs.rmSync(file, { force: true });
      if (original) fs.writeFileSync(seed, original);
      else fs.rmSync(seed, { force: true });
    }
  });
