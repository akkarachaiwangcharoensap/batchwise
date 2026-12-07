import { test, expect } from "./fixtures";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CATEGORY_KEY_SQL } from "../../lib/category-overrides";
import { currentFlyerWeek } from "../../lib/flyer-history";

const snapshot = "a".repeat(64);
const jobId = "12345678-1234-1234-1234-123456789abc";
for (const width of [320, 390, 1280]) {
  test(`weekly product clarification saves, retries, retains filters and reloads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    let text = "";
    let revision = "";
    let retried = false;
    let newerManualEdit = false;
    const requests: Record<string, unknown>[] = [];
    const overview = () => ({
      week: currentFlyerWeek(),
      eligible: 2,
      stored: 2,
      flyers: 1,
      stores: [{ name: "Fixture Grocery", offers: 2 }],
      categories: ["produce"],
      excluded: {
        expired: 0,
        upcoming: 0,
        undated: 0,
        unsupported_category: 0,
        non_product: 0,
      },
      results: [
        {
          item_id: 1,
          name: "Apples",
          merchant: "Fixture Grocery",
          category: "produce",
          status: retried ? "checks_passed" : "failed",
          phase: retried ? null : "llm",
          reason: retried ? null : "The model timed out.",
          recovery: { scope: "weekly", snapshot },
        },
        {
          item_id: 2,
          name: "Potatoes",
          merchant: "Fixture Grocery",
          category: "produce",
          status: "checks_passed",
        },
      ],
      resultWeek: currentFlyerWeek(),
    });
    await page.route("**/api/enrichment/overview", (route) =>
      route.fulfill({ json: overview() }),
    );
    await page.route("**/api/enrichment", (route) =>
      route.fulfill({
        json: { enabled: true, mode: "local", reason: "", job: null },
      }),
    );
    await page.route("**/api/items/1/analysis/recovery*", (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        requests.push(body);
        text = body.clarification;
        revision = "b".repeat(64);
        return route.fulfill({
          status: 202,
          json: {
            saved: true,
            job: {
              id: jobId,
              dataset: "enrichment",
              status: "queued",
              stage: "queued",
              started_at: new Date().toISOString(),
              message: "Queued",
            },
          },
        });
      }
      return route.fulfill({
        json: {
          enabled: true,
          mode: "local",
          reason: "",
          recovery: {
            scope: "weekly",
            snapshot,
            item_id: 1,
            key: "offer-identity",
            status: retried ? "checks_passed" : "failed",
            phase: retried ? null : "llm",
            reason: retried ? null : "The model timed out.",
            revision,
            clarification: text,
            clarification_applied: retried,
            applied_fields: retried ? ["description", "quantity", "price"] : [],
            clarified_fields: retried ? ["quantity", "price"] : [],
            review: newerManualEdit
              ? [
                  "Kept your newer manual quantity correction. Save the clarification again to replace it.",
                ]
              : [],
          },
        },
      });
    });
    await page.route(`**/api/jobs/${jobId}`, (route) => {
      retried = true;
      return route.fulfill({
        json: {
          id: jobId,
          dataset: "enrichment",
          status: "done",
          stage: "done",
          message: "Product retry finished. Review clarified details.",
          started_at: new Date().toISOString(),
        },
      });
    });
    await page.goto("/data?tab=analysis");
    const results = page.locator(".analysis-results");
    await results
      .getByRole("combobox", { name: "Store", exact: true })
      .selectOption("Fixture Grocery");
    await results
      .getByRole("button", { name: "Clarify this product", exact: true })
      .click();
    const panel = results.getByRole("region", {
      name: "Correct or clarify analysis",
    });
    const input = panel.getByLabel("Clarification or corrected offer text");
    await expect(input).toBeFocused();
    await expect(panel).toContainText("Extract details needs another attempt");
    expect((await panel.boundingBox())!.width).toBeGreaterThan(180);
    expect(
      (await panel
        .getByRole("button", { name: "Save & reanalyze" })
        .boundingBox())!.height,
    ).toBeLessThan(100);
    await expect(
      panel.getByRole("button", { name: "Save & reanalyze" }),
    ).toBeDisabled();
    await input.fill("One 500 g package for $2.99.");
    await panel.getByRole("button", { name: "Save & reanalyze" }).click();
    await expect(
      panel.getByText("Product retry finished. Review clarified details."),
    ).toBeVisible();
    await expect(panel).toContainText("Saved product details");
    await expect(panel).toContainText("package size / pricing unit, price");
    await expect(panel).not.toContainText("description");
    await expect(
      panel.getByRole("button", { name: "Save & reanalyze" }),
    ).toBeDisabled();
    expect(requests).toEqual([
      {
        key: "offer-identity",
        scope: "weekly",
        snapshot,
        revision: "",
        clarification: text,
      },
    ]);
    await expect(
      results.getByRole("combobox", { name: "Store", exact: true }),
    ).toHaveValue("Fixture Grocery");
    await expect(results).toContainText("Potatoes");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/analysis-recovery-${width}.png`,
      fullPage: true,
    });
    await panel.screenshot({
      path: `test-results/analysis-recovery-panel-${width}.png`,
    });
    newerManualEdit = true;
    await page.reload();
    await results
      .getByRole("button", { name: "Clarify this product", exact: true })
      .click();
    await expect(
      panel.getByLabel("Clarification or corrected offer text"),
    ).toHaveValue(text);
    await expect(
      panel.getByRole("button", { name: "Save & reanalyze" }),
    ).toBeEnabled();
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(
      results.getByRole("button", {
        name: "Clarify this product",
        exact: true,
      }),
    ).toBeFocused();
  });
}

for (const width of [390, 1280]) {
  test(`failed item offers correction and preserves a saved clarification after queue failure at ${width}px`, async ({
    page,
  }) => {
    const root = "/tmp/flyer-web-e2e";
    const db = new Database(path.join(root, "flyers.db"), { readonly: true });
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
    const file = path.join(
      root,
      "state/enrichment/item-history",
      createHash("sha256").update(item.key).digest("hex") + ".json",
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const previous = fs.existsSync(file) ? fs.readFileSync(file) : null;
    fs.writeFileSync(
      file,
      JSON.stringify({
        identity: item.key,
        source_hash: item.content_hash,
        source_price: item.price,
        stage: "llm",
        outcome: "failed",
        updated_at: new Date().toISOString(),
        events: [],
        result: {
          status: "failed",
          code: "invalid_model_output",
          phase: "llm",
          stages: { capture: "done", ocr: "done", llm: "failed" },
        },
      }),
    );
    let revision = "";
    let text = "";
    let posts = 0;
    let reads = 0;
    const firstRead = Promise.withResolvers<void>();
    await page.route("**/api/items/1/analysis/recovery*", (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        expect(body.revision).toBe(revision);
        revision = "b".repeat(64);
        text = body.clarification;
        posts++;
        if (posts === 1)
          return route.fulfill({
            status: 409,
            json: {
              saved: true,
              error:
                "Clarification saved, but analysis could not be queued. Retry after other analysis has stopped.",
            },
          });
        return route.fulfill({
          status: 202,
          json: {
            saved: true,
            job: {
              id: jobId,
              dataset: "enrichment",
              status: "done",
              message: "Retry complete",
              started_at: new Date().toISOString(),
            },
          },
        });
      }
      if (++reads === 1)
        return firstRead.promise.then(() =>
          route.fulfill({
            status: 503,
            json: { error: "Saved analysis is temporarily unavailable." },
          }),
        );
      return route.fulfill({
        json: {
          enabled: true,
          mode: "token",
          reason: "",
          recovery: {
            scope: "item",
            snapshot,
            item_id: 1,
            key: item.key,
            status: "ready",
            fresh: true,
            revision,
            clarification: text,
          },
        },
      });
    });
    try {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/item/1");
      const historyLength = await page.evaluate(() => window.history.length);
      await page
        .getByRole("link", { name: "Clarify this product", exact: true })
        .click();
      await expect(page).toHaveURL(/#clarify-product$/);
      expect(await page.evaluate(() => window.history.length)).toBe(
        historyLength,
      );
      const history = page.getByRole("region", {
        name: "AI results & activity",
      });
      const panel = history.getByRole("region", {
        name: "Correct or clarify analysis",
      });
      const clarification = panel.getByLabel(
        "Clarification or corrected offer text",
      );
      await expect(panel.getByText("Loading saved analysis…")).toBeVisible();
      await clarification.fill("The package contains 500 g.");
      firstRead.resolve();
      await expect(panel.getByRole("alert")).toContainText(
        "temporarily unavailable",
      );
      await expect(clarification).toHaveValue("The package contains 500 g.");
      await panel.getByRole("button", { name: "Check again" }).click();
      await expect(panel).toContainText("will start a fresh analysis");
      await expect(clarification).toHaveValue("The package contains 500 g.");
      await expect(
        panel.getByRole("button", { name: "Save & reanalyze" }),
      ).toBeDisabled();
      await panel
        .getByLabel("Action token", { exact: true })
        .fill("fixture-token");
      await panel.getByRole("button", { name: "Save & reanalyze" }).click();
      await expect(panel.getByRole("alert")).toContainText(
        "Clarification saved",
      );
      await expect(
        panel.getByLabel("Clarification or corrected offer text"),
      ).toHaveValue(text);
      await panel
        .getByRole("button", { name: "Retry saved clarification", exact: true })
        .click();
      expect(posts).toBe(2);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.getByRole("link", { name: "Edit item", exact: true }).click();
      await expect(
        page.getByRole("tab", { name: "Overview", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#edit-item")).toHaveAttribute("open", "");
      await page.getByRole("tab", { name: "AI analysis", exact: true }).click();
      await expect(panel).toBeVisible();
    } finally {
      firstRead.resolve();
      if (previous) fs.writeFileSync(file, previous);
      else fs.rmSync(file, { force: true });
    }
  });
}
