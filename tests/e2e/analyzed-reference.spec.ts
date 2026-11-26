import { test, expect } from "./fixtures";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CATEGORY_KEY_SQL } from "../../lib/category-overrides";
import { openItemEditor } from "./item-editor";

for (const scenario of ["kiwi", "garlic"] as const)
  for (const width of [390, 1280])
    test(`${scenario}: analyzed Custom defaults agree in Browse/detail and preserve personal decisions at ${width}px`, async ({
      page,
      browser,
    }) => {
      test.setTimeout(60000);
      const garlic = scenario === "garlic";
      const referenceName = garlic ? "Garlic" : "Kiwi";
      const sourcePrice = garlic ? 4.99 : 4;
      const root = "/tmp/flyer-web-e2e";
      const file = path.join(root, "flyers.db");
      const db = new Database(file);
      const columns = [
        "name",
        "price",
        "price_display",
        "calc_unit",
        "calc_unit_price",
        "calc_basis",
        "post_price_text",
        "description",
        "content_hash",
        "updated_at",
      ];
      const original = db
        .prepare(`SELECT ${columns.join(",")} FROM items WHERE id=2`)
        .get() as Record<string, unknown>;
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
      let auditFile = "";
      const other = await browser.newContext();
      try {
        db.prepare(
          "UPDATE items SET name=?,price=?,price_display=?,calc_unit=?,calc_unit_price=?,calc_basis=?,post_price_text=NULL,description=NULL,content_hash=?,updated_at='2099-01-01 00:00:00' WHERE id=2",
        ).run(
          garlic ? "AIL BIOLOGIQUE | ORGANIC GARLIC" : "Kiwis 1 kg",
          sourcePrice,
          "$" + sourcePrice.toFixed(2),
          garlic ? null : "per_100g",
          garlic ? null : 0.4,
          garlic ? null : "1 kg",
          `custom-fallback-${scenario}-${width}`,
        );
        const item = db
          .prepare(
            `SELECT i.name,i.content_hash,${CATEGORY_KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=2`,
          )
          .get() as { name: string; content_hash: string; key: string };
        db.close();
        match();
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/references");
        await page
          .getByRole("button", { name: "Add custom reference", exact: true })
          .click();
        await page
          .getByLabel("Reference name", { exact: true })
          .fill(referenceName);
        await page.getByLabel("Average price (CAD)", { exact: true }).fill("8");
        await page
          .getByRole("button", { name: "Save custom reference", exact: true })
          .click();
        await expect(
          page.getByRole("button", {
            name: `Edit ${referenceName}`,
            exact: true,
          }),
        ).toBeVisible();
        await page.goto("/item/2?province=ON");
        await expect(
          page.getByText("Choose a reference to compare prices.", {
            exact: true,
          }),
        ).toBeVisible();
        const history = path.join(root, "state", "enrichment", "item-history");
        fs.mkdirSync(history, { recursive: true });
        auditFile = path.join(
          history,
          createHash("sha256").update(item.key).digest("hex") + ".json",
        );
        const at = "2026-11-18T12:00:00Z";
        fs.writeFileSync(
          auditFile,
          JSON.stringify({
            identity: item.key,
            source_hash: item.content_hash,
            source_price: sourcePrice,
            stage: "validation",
            outcome: "succeeded",
            updated_at: at,
            events: [],
            result: {
              status: garlic ? "needs_review" : "checks_passed",
              extracted_at: at,
              fields: {
                product: garlic ? "metro" : item.name,
                category: "produce",
                quantity_text: garlic ? "115 g" : "1 kg",
                price_text: "$" + sourcePrice,
                conditions: [],
              },
              issues: garlic
                ? [
                    "Model repeated conditions.",
                    "Product does not exactly agree with the verified source title.",
                    "Purchase conditions include validity dates or unrelated date text.",
                  ]
                : [],
            },
          }),
        );
        await page.reload();
        const comparison = page.locator(".reference-context");
        await expect(comparison).toContainText("Automatic Custom reference");
        await expect(page.locator(".reference-summary")).toContainText(
          referenceName,
        );
        if (garlic) {
          await expect(comparison).toContainText(
            "Organic flyer item compared with a general Garlic reference",
          );
          await expect(comparison.locator(".reference-difference")).toHaveCount(
            0,
          );
          await expect(comparison).toContainText(
            "No reliable flyer quantity is available",
          );
          await page.getByRole("tab", { name: "AI analysis" }).click();
          await page.getByText("Suggested details", { exact: true }).click();
          await expect(
            page.getByRole("region", { name: "AI results & activity" }),
          ).toContainText("metro");
        } else
          await expect(
            comparison.locator(".reference-difference"),
          ).toContainText("50.0% below");
        const snapshot = await (
          await page.request.get("/api/user-data")
        ).json();
        expect(
          snapshot.records.filter(
            (r: { key: string; value: unknown }) =>
              r.key.startsWith("flyer:benchmark-choice:") && r.value,
          ),
        ).toHaveLength(0);
        const privatePage = await other.newPage();
        await privatePage.goto("http://127.0.0.1:3101/item/2?province=ON");
        await expect(
          privatePage.getByText("Choose a reference to compare prices.", {
            exact: true,
          }),
        ).toBeVisible();
        await page.goto(`/?q=${garlic ? "GARLIC" : "Kiwis"}&province=ON`);
        const tile = page
          .locator(".tile")
          .filter({ has: page.locator('a.tile__link[href^="/item/2?"]') });
        if (garlic) {
          await expect(tile.locator(".benchmark-badge summary")).toContainText(
            "Check details",
          );
          await expect(tile.locator(".benchmark-badge__product")).toHaveText(
            "Garlic",
          );
          await tile.locator(".benchmark-badge summary").click();
          await expect(tile.locator(".benchmark-badge")).toContainText(
            "Organic flyer item",
          );
          await expect(tile.locator(".benchmark-badge")).not.toContainText("%");
        } else {
          await expect(tile.locator(".benchmark-badge summary")).toContainText(
            "50% below",
          );
          await expect(tile.locator(".benchmark-badge__source")).toContainText(
            "Custom estimate",
          );
          await expect(tile.locator(".benchmark-badge__product")).toHaveText(
            "Kiwi",
          );
        }
        await tile.locator("a.tile__link").click();
        await openItemEditor(page, "Comparison");
        await page
          .getByRole("button", { name: "Remove reference", exact: true })
          .click();
        await page.reload();
        await expect(
          page.getByText("Choose a reference to compare prices.", {
            exact: true,
          }),
        ).toBeVisible();
        if (garlic) {
          await page.getByRole("tab", { name: "AI analysis" }).click();
          const section = page.getByRole("region", {
            name: "AI results & activity",
          });
          await expect(
            section.getByRole("button", {
              name: "Use suggested reference",
              exact: true,
            }),
          ).toBeVisible();
          let runState = "idle",
            reject = true;
          const jobId = "12345678-1234-1234-1234-123456789abc";
          const job = () => ({
            id: jobId,
            dataset: "enrichment",
            analysis_item_id: 2,
            status: runState === "done" ? "done" : "running",
            stage: runState === "done" ? "done" : "ocr",
            message:
              runState === "done"
                ? "Item analysis finished."
                : "Reading the garlic offer",
            analysis: {
              outcome: runState,
              completed: runState === "done" ? 1 : 0,
              total: 1,
            },
          });
          await page.route("**/api/items/2/analysis", async (route) => {
            if (route.request().method() === "POST") {
              if (reject)
                return route.fulfill({
                  status: 503,
                  json: { error: "Test worker could not start." },
                });
              runState = "running";
              return route.fulfill({ status: 202, json: job() });
            }
            const fresh = await (
              await page.request.get("/api/items/2/analysis")
            ).json();
            return route.fulfill({
              json: {
                ...fresh,
                enabled: true,
                mode: "local",
                reason: "",
                job: runState === "idle" ? null : job(),
              },
            });
          });
          await page.reload();
          await expect(
            section.getByRole("button", { name: "Analyze again", exact: true }),
          ).toBeEnabled();
          await section
            .getByRole("button", { name: "Analyze again", exact: true })
            .click();
          await expect(section.getByRole("alert")).toContainText(
            "Test worker could not start",
          );
          await expect(
            section.getByRole("button", {
              name: "Use suggested reference",
              exact: true,
            }),
          ).toBeVisible();
          reject = false;
          await section
            .getByRole("button", { name: "Analyze again", exact: true })
            .click();
          await expect(section).toContainText(
            "Analysis started with automatic reference suggestions",
          );
          const repaired = JSON.parse(fs.readFileSync(auditFile, "utf8"));
          repaired.updated_at = "2026-11-18T13:00:00Z";
          repaired.result = {
            ...repaired.result,
            status: "checks_passed",
            extracted_at: repaired.updated_at,
            fields: {
              ...repaired.result.fields,
              product: item.name,
              conditions: [],
            },
            issues: [],
            field_origins: {
              product:
                "Confirmed from the verified flyer title and OCR; corrected the model's product name.",
              conditions:
                "Removed repeated conditions or validity-date-only text; purchase restrictions were retained.",
            },
          };
          fs.writeFileSync(auditFile, JSON.stringify(repaired));
          runState = "done";
          await expect(section).toContainText("Item analysis finished.");
          await expect(page.locator(".reference-summary")).toContainText(
            referenceName,
          );
          await page.reload();
          await expect(page.locator(".reference-summary")).toContainText(
            referenceName,
          );
          await section.getByText("Suggested details", { exact: true }).click();
          await section
            .getByText("Flyer evidence & OCR", { exact: true })
            .click();
          await expect(
            section.getByRole("list", { name: "Evidence corrections" }),
          ).toContainText("verified flyer title and OCR");
          await expect(section).not.toContainText("metro");
          await openItemEditor(page, "Comparison");
          await page
            .getByRole("button", { name: "Remove reference", exact: true })
            .click();
          await page.getByRole("tab", { name: "AI analysis" }).click();
          await section
            .getByRole("button", {
              name: "Use suggested reference",
              exact: true,
            })
            .click();
          await expect(page.locator(".reference-summary")).toContainText(
            referenceName,
          );
        } else {
          await openItemEditor(page, "Comparison");
          await page
            .getByRole("button", {
              name: "Reset to suggested reference",
              exact: true,
            })
            .click();
          await expect(page.locator(".reference-summary")).toContainText(
            referenceName,
          );
          await page
            .getByRole("button", { name: "Close editor", exact: true })
            .click();
        }
        await page.screenshot({
          path: `test-results/analyzed-reference-${scenario}-${width}.png`,
          fullPage: true,
        });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        await page.goto("/references");
        await page
          .getByRole("button", { name: `Delete ${referenceName}`, exact: true })
          .click();
        await page
          .getByRole("button", { name: "Delete reference", exact: true })
          .click();
        await page.goto("/item/2?province=ON");
        await expect(
          page.getByText("Choose a reference to compare prices.", {
            exact: true,
          }),
        ).toBeVisible();
      } finally {
        await other.close();
        if (db.open) db.close();
        if (auditFile) fs.rmSync(auditFile, { force: true });
        const restore = new Database(file);
        restore
          .prepare(
            `UPDATE items SET ${columns.map((column) => column + "=?").join(",")} WHERE id=2`,
          )
          .run(...columns.map((column) => original[column]));
        restore.close();
        match();
      }
    });
