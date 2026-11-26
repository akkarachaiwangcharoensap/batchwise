import { test, expect } from "./fixtures";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

for (const width of [390, 1280])
  test(`Browse and item detail agree on an explicitly assumed price preview at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    const root = "/tmp/flyer-web-e2e";
    const file = path.join(root, "flyers.db");
    const source = new Database(file);
    const original = source
      .prepare(
        "SELECT name,calc_unit,calc_unit_price,calc_basis,post_price_text,description,content_hash,updated_at FROM items WHERE id=2",
      )
      .get() as Record<string, unknown>;
    const seeds = ["item-prices.json", "item-categories.json"].map((name) => ({
      file: path.join(root, name),
      value: fs.existsSync(path.join(root, name))
        ? fs.readFileSync(path.join(root, name))
        : null,
    }));
    const match = () =>
      execFileSync(
        path.resolve(".venv/bin/python"),
        ["-m", "grocery_pipeline", "match"],
        {
          env: {
            ...process.env,
            FLYER_DB: file,
            STATSCAN_DB: path.join(root, "statscan.db"),
            BENCHMARK_DB: path.join(root, "benchmark.db"),
            PIPELINE_STATE_DIR: path.join(root, "state"),
          },
          stdio: "pipe",
        },
      );
    try {
      for (const seed of seeds)
        fs.writeFileSync(
          seed.file,
          JSON.stringify({ version: 1, entries: [] }),
        );
      source
        .prepare(
          "UPDATE items SET name='Apples',calc_unit=NULL,calc_unit_price=NULL,calc_basis=NULL,post_price_text=NULL,description=NULL,content_hash=?,updated_at=(SELECT datetime(MAX(updated_at),'+1 second') FROM items) WHERE id=2",
        )
        .run(`assumed-reference-fixture-${width}`);
      source.close();
      match();
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/?q=Apples&province=ON");
      const tile = page
        .locator(".tile")
        .filter({ has: page.locator('a.tile__link[href^="/item/2?"]') });
      const badge = tile.locator(".benchmark-badge");
      await expect(badge.locator("summary")).toContainText("10% above");
      await expect(badge.locator(".benchmark-badge__source")).toContainText(
        "StatCan avg",
      );
      await expect(badge.locator(".benchmark-badge__warnings")).toContainText(
        "Assumed price",
      );
      await badge.locator("summary").click();
      await expect(badge).toContainText("Assuming $2.00 per lb");
      await expect(badge).toContainText("Ontario");
      await expect(badge).not.toContainText("estimate");
      await expect(badge).not.toContainText("verify flyer");
      await expect(badge.locator(".comparison-bar__track")).toHaveCount(2);
      await expect(badge.locator(".benchmark-badge__product")).toContainText(
        "Apples",
      );
      await expect(
        tile.locator(".origin-badge--source, .origin-badge--rules"),
      ).toHaveCount(0);
      await page.screenshot({
        path: `test-results/comparison-preview-${width}.png`,
        fullPage: true,
      });
      await tile.locator("a.tile__link").click();
      await expect(page.locator(".detail")).toBeVisible({ timeout: 15000 });
      await expect(
        page.locator('.reference-summary[data-source="statscan"]'),
      ).toContainText("Apples");
      const sourceLink = page.getByRole("link", {
        name: "View this product on Statistics Canada",
      });
      await expect(sourceLink).toBeVisible();
      const breakdown = page.locator(".reference-context .price-comparison");
      await expect(breakdown).not.toContainText("per kg");
      await expect(breakdown.locator("figcaption")).toContainText("kg");
      const widths = await breakdown
        .locator(".comparison-bar__track > span")
        .evaluateAll((nodes) =>
          nodes.map((node) => parseFloat((node as HTMLElement).style.width)),
        );
      expect(Math.max(...widths)).toBe(100);
      expect(widths[0]).toBeGreaterThan(widths[1]);
      await breakdown.screenshot({
        path: `test-results/benchmark-breakdown-${width}.png`,
      });
      const sourceUrl = new URL((await sourceLink.getAttribute("href"))!);
      expect(sourceUrl.hostname).toBe("www150.statcan.gc.ca");
      expect(sourceUrl.searchParams.get("pickMembers[1]")).toBe("2.21");
      await expect(page.locator(".detail")).toContainText(
        "10.2% above average",
      );
      await expect(page.locator(".detail")).toContainText(
        "Assuming $2.00 per lb",
      );
      await page
        .getByRole("link", { name: "Browse", exact: false })
        .first()
        .click();
      await expect(badge.locator("summary")).toContainText("10% above");
      await expect(badge.locator(".benchmark-badge__source")).toContainText(
        "StatCan avg",
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    } finally {
      if (source.open) source.close();
      const restore = new Database(file);
      const keys = Object.keys(original);
      restore
        .prepare(
          `UPDATE items SET ${keys.map((key) => `${key}=?`).join(",")} WHERE id=2`,
        )
        .run(...keys.map((key) => original[key]));
      restore.close();
      for (const seed of seeds)
        if (seed.value) fs.writeFileSync(seed.file, seed.value);
        else fs.rmSync(seed.file, { force: true });
      match();
    }
  });
