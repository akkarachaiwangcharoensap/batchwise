import { test, expect } from "./fixtures";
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
        tile.getByText("Bakery (manual)", { exact: true }),
      ).toBeVisible();
      await expect(
        tile.getByText("AI extracted", { exact: true }),
      ).toBeVisible();
      const manualColor = await tile
        .locator(".tag--manual")
        .evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(
        await tile
          .locator(".origin-badge--automatic")
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      ).not.toBe(manualColor);
      await tile.locator("a.tile__link").click();
      await page.getByRole("tab", { name: "AI analysis" }).click();
      const history = page.getByRole("region", {
        name: "AI results & activity",
      });
      await expect(history).toContainText("Review uncertain details");
      await expect(history).toContainText(
        "AI suggestions are ready. Check the notes below.",
      );
      await history.getByText("Activity (3)", { exact: true }).click();
      const events = history.getByRole("list", {
        name: "Item activity",
      });
      await expect(events).toContainText("AI analysis");
      await expect(events).not.toContainText("Manual category saved: bakery");
      await expect(events.locator(`time[datetime="${at}"]`)).toHaveCount(3);
      await page.getByRole("tab", { name: "Change history" }).click();
      await expect(
        page.getByRole("region", { name: "Product changes" }),
      ).toContainText("Bakery");
      await page.getByRole("tab", { name: "AI analysis" }).click();
      await history.getByText("Suggested details", { exact: true }).click();
      await expect(history).toContainText("$999");
      await expect(history).toContainText("Price disagrees with source.");
      await expect(history).toContainText("1 detail needs review.");
      await history
        .getByRole("button", { name: "Clear activity", exact: true })
        .click();
      await expect(history).toContainText(
        "Your price, AI results and saved run logs will stay",
      );
      await history
        .getByRole("button", { name: "Clear listed activity", exact: true })
        .click();
      await expect(history).toContainText("Activity (0)");
      await expect(history).toContainText("$999");
      await expect(page.locator(".detail__price")).not.toContainText("$999");
      await expect(page.locator(".tag--manual").first()).toContainText(
        "Bakery",
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.screenshot({
        path: `test-results/item-extraction-${width}.png`,
        fullPage: true,
      });
      await page
        .getByRole("link", { name: "Browse", exact: false })
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp("q="));
    } finally {
      fs.rmSync(file, { force: true });
      if (original) fs.writeFileSync(seed, original);
      else fs.rmSync(seed, { force: true });
    }
  });

for (const width of [390, 1280])
  test(`single offer analysis shows progress, cancellation and resume at ${width}px`, async ({
    page,
  }) => {
    const { item } = await (
      await page.request.get("/api/items/2/price")
    ).json();
    const id = "12345678-1234-1234-1234-123456789abc";
    let stage = "idle";
    const actions: string[] = [];
    const job = () =>
      stage === "idle"
        ? null
        : {
            id,
            dataset: "enrichment",
            analysis_item_id: 2,
            status:
              stage === "cancelled"
                ? "cancelled"
                : stage === "done"
                  ? "succeeded"
                  : "running",
            stage: stage === "done" ? "done" : "ocr",
            message:
              stage === "done"
                ? "Item analysis finished."
                : "Reading Apples 1 kg · Fixture Store",
            analysis: {
              total: 1,
              completed: stage === "done" ? 1 : 0,
              outcome: stage === "done" ? "done" : stage,
            },
          };
    await page.route("**/api/items/2/analysis", async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        expect(body.key).toBe(item.category_key);
        actions.push(body.action);
        stage = "running";
        return route.fulfill({ status: 202, json: job() });
      }
      return route.fulfill({
        json: {
          enabled: true,
          mode: "local",
          reason: "",
          job: job(),
          item,
          run: null,
        },
      });
    });
    await page.route(`**/api/enrichment/jobs/${id}/cancel`, async (route) => {
      expect(route.request().method()).toBe("POST");
      stage = "cancelled";
      return route.fulfill({ status: 202, json: job() });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2#extraction-history");
    const section = page.getByRole("region", { name: "AI results & activity" });
    await section
      .getByRole("button", { name: "Analyze item", exact: true })
      .click();
    await expect(
      section.getByRole("progressbar", { name: "Item analysis progress" }),
    ).toBeVisible();
    await expect(section).toContainText("Reading Apples 1 kg · Fixture Store");
    await section
      .getByRole("button", { name: "Cancel analysis", exact: true })
      .click();
    await expect(
      section.getByRole("button", { name: "Resume analysis", exact: true }),
    ).toBeVisible();
    await section
      .getByRole("button", { name: "Resume analysis", exact: true })
      .click();
    await expect(
      section.getByRole("button", { name: "Cancel analysis", exact: true }),
    ).toBeEnabled();
    stage = "done";
    await expect(section).toContainText("Item analysis finished.");
    await expect(section.getByRole("progressbar")).toHaveCount(0);
    expect(actions).toEqual(["restart", "resume"]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/item-analysis-${width}.png`,
      fullPage: true,
    });
  });

test("item analysis links to a weekly run that currently owns the worker", async ({
  page,
}) => {
  const { item } = await (await page.request.get("/api/items/2/price")).json();
  await page.route("**/api/items/2/analysis", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        mode: "local",
        reason: "Another analysis is running.",
        blocking_href: "/data",
        job: null,
        run: null,
        item,
      },
    }),
  );
  await page.goto("/item/2#extraction-history");
  const section = page.getByRole("region", { name: "AI results & activity" });
  await expect(
    section.getByRole("button", { name: "Analyze item", exact: true }),
  ).toBeDisabled();
  await expect(
    section.getByRole("link", { name: "View running analysis" }),
  ).toHaveAttribute("href", "/data");
});

test("a saved capture obstruction explains why AI did not run", async ({
  page,
}) => {
  const directory = "/tmp/flyer-web-e2e";
  const { item } = await (await page.request.get("/api/items/3/price")).json();
  const db = new Database(path.join(directory, "flyers.db"), {
    readonly: true,
  });
  const { content_hash } = db
    .prepare("SELECT content_hash FROM items WHERE id=3")
    .get() as { content_hash: string };
  db.close();
  const root = path.join(directory, "state", "enrichment", "item-history");
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(
    root,
    createHash("sha256").update(item.category_key).digest("hex") + ".json",
  );
  const previous = fs.existsSync(file) ? fs.readFileSync(file) : null;
  const at = "2026-11-18T00:53:46Z";
  fs.writeFileSync(
    file,
    JSON.stringify({
      identity: item.category_key,
      source_hash: content_hash,
      source_price: item.source_price,
      stage: "validation",
      outcome: "failed",
      updated_at: at,
      events: [
        {
          at,
          stage: "validation",
          outcome: "failed",
          message:
            "Offer extraction failed; continuing with the remaining offers.",
        },
      ],
      result: { status: "failed", code: "obscured_or_clipped" },
    }),
  );
  try {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/item/3#extraction-history");
    const section = page.getByRole("region", { name: "AI results & activity" });
    await expect(section).toContainText("covered by another page element");
    await expect(section).toContainText("OCR and AI extraction did not run");
    await section.getByText("Activity (1)", { exact: true }).click();
    await expect(
      section.getByRole("list", { name: "Item activity" }),
    ).toContainText("Opening the original offer");
    await expect(
      section.getByRole("list", { name: "Item activity" }),
    ).not.toContainText("Checking details");
    await expect(page.locator(".origin-badge--automatic")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
  } finally {
    if (previous) fs.writeFileSync(file, previous);
    else fs.rmSync(file, { force: true });
  }
});
