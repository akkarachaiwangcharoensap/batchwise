import { test, expect } from "./fixtures";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { CATEGORY_KEY_SQL } from "../../lib/category-overrides";

function seedReview() {
  const directory = "/tmp/flyer-web-e2e";
  const db = new Database(path.join(directory, "flyers.db"), {
    readonly: true,
  });
  const item = db
    .prepare(
      `SELECT i.name,i.price,i.content_hash,${CATEGORY_KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=346`,
    )
    .get() as {
    name: string;
    price: number;
    content_hash: string;
    key: string;
  };
  db.close();
  const file = path.join(
    directory,
    "state",
    "enrichment",
    "item-history",
    createHash("sha256").update(item.key).digest("hex") + ".json",
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const previous = fs.existsSync(file) ? fs.readFileSync(file) : null;
  const at = "2026-11-25T12:00:00Z";
  const record = {
    identity: item.key,
    source_hash: item.content_hash,
    source_price: item.price,
    stage: "validation",
    outcome: "succeeded",
    updated_at: at,
    events: Array.from({ length: 11 }, (_, index) => ({
      at: new Date(Date.parse(at) - index * 1000).toISOString(),
      stage: "validation",
      outcome: "succeeded",
      message: `Raw diagnostic entry ${index + 1}`,
    })),
    result: {
      status: "needs_review",
      extracted_at: at,
      fields: {
        product: item.name,
        category: "produce",
        price_text: "12.99 /1b 28.64 /kg",
        quantity_text: "1b",
        conditions: ["Member pricing applies"],
      },
      issues: [
        "Quantity lacks a supported explicit unit or contains ambiguous terms.",
        "Extracted price does not unambiguously agree with the source price.",
        "Purchase conditions include validity dates or unrelated date text.",
      ],
      application: {
        changes: [],
        confirmed: ["name"],
        review: [
          "Check possible purchase conditions before using these prices or quantities.",
        ],
        reference_status: "review",
      },
      reference_classification: {
        status: "confirmed",
        family: "Apples",
        series: "Apples, per kilogram",
      },
      detail_evidence: {
        verified_title: item.name,
        verified_price: String(item.price),
        ocr_excerpt: "Original flyer text · DIAGNOSTIC-OCR-MARKER",
        conditions_complete: false,
        model_fields: {
          product: "ORIGINAL-MODEL-TITLE",
          price_text: "12.99 /1b",
          quantity_text: "1b",
          category: "produce",
          conditions: [
            "Member pricing applies",
            "Valid Nov 19, 2026 — Nov 25, 2026",
            "Valid Nov 19, 2026 — Nov 25, 2026",
          ],
        },
      },
    },
  };
  fs.writeFileSync(file, JSON.stringify(record));
  return {
    file,
    record,
    restore: () => {
      if (previous) fs.writeFileSync(file, previous);
      else fs.rmSync(file, { force: true });
    },
  };
}

for (const width of [320, 390, 1280])
  test(`item summary separates flagged evidence, category and reference candidate at ${width}px`, async ({
    page,
  }) => {
    const seeded = seedReview();
    try {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/item/346?province=ON&tab=analysis");
      const panel = page.getByRole("region", { name: "AI results & activity" });
      await expect(
        panel.getByText("Needs your review", { exact: true }),
      ).toBeVisible();
      const review = panel.getByRole("button", {
        name: "Review item",
        exact: true,
      });
      await review.focus();
      await review.press("Enter");
      await expect(
        panel.getByRole("heading", { name: "What needs attention" }),
      ).toBeFocused();
      await expect(
        panel.getByRole("list", { name: "Areas to review" }).locator("li"),
      ).toHaveCount(2);
      await expect(panel.locator(".item-ai-review code").first()).toHaveText(
        "1b",
      );
      const reference = panel.locator(".item-ai-result-cards article").nth(2);
      await expect(reference).toContainText("Needs review");
      await expect(reference).toContainText("Candidate only");
      await expect(reference).not.toContainText("Reference updated");
      await expect(panel.locator(".item-ai-save-status")).toContainText(
        "No changes saved",
      );
      await expect(
        panel.locator(".item-ai-result-cards article").nth(1),
      ).toContainText("accuracy unmeasured");
      const stages = panel.getByRole("list", {
        name: "Analysis stages",
        exact: true,
      });
      await expect(stages.locator("li")).toHaveCount(5);
      await expect(stages.locator("li").nth(3)).toHaveAttribute(
        "data-state",
        "review",
      );
      await expect(stages).not.toContainText("%");
      await expect(
        panel.getByText("DIAGNOSTIC-OCR-MARKER", { exact: false }),
      ).not.toBeVisible();
      await expect(
        panel.getByText("ORIGINAL-MODEL-TITLE", { exact: true }),
      ).not.toBeVisible();
      await page.screenshot({
        path: `test-results/item-ai-summary-${width}.png`,
        fullPage: true,
      });
      const suggested = panel.getByText("Suggested details", { exact: true });
      await suggested.focus();
      await suggested.press("Enter");
      await expect(
        panel.getByText("Extracted quantity text", { exact: true }),
      ).toBeVisible();
      const evidence = panel.getByText("Flyer evidence & OCR", { exact: true });
      await evidence.focus();
      await evidence.press("Enter");
      await expect(
        panel.getByText("Verified source title", { exact: true }),
      ).toBeVisible();
      const ocr = panel.getByText("Show OCR excerpt", { exact: true });
      await ocr.focus();
      await ocr.press("Enter");
      await expect(panel.locator(".item-ai-ocr")).toContainText(
        "DIAGNOSTIC-OCR-MARKER",
      );
      await panel.getByText("Original AI output", { exact: true }).click();
      await expect(
        panel.getByText("ORIGINAL-MODEL-TITLE", { exact: true }),
      ).toBeVisible();
      await expect(panel.getByText(/Purchase conditions \(/)).toHaveCount(0);
      await panel.getByText("All review notes (2)", { exact: true }).click();
      await expect(
        panel.getByText(
          "Extracted price does not unambiguously agree with the source price.",
          { exact: true },
        ),
      ).toBeVisible();
      const activity = panel.getByText("Activity (11)", { exact: true });
      await activity.click();
      const events = panel.getByRole("list", {
        name: "Item activity",
        exact: true,
      });
      await expect(events.locator(":scope > li")).toHaveCount(5);
      await expect(
        events.getByText("Raw diagnostic entry 1", { exact: true }),
      ).not.toBeVisible();
      await events.locator("summary").first().click();
      await expect(
        events.getByText("Raw diagnostic entry 1", { exact: true }),
      ).toBeVisible();
      const pager = panel.getByRole("navigation", {
        name: "Item activity pages",
      });
      await pager.getByRole("button", { name: "Older activity" }).click();
      await expect(events.locator(":scope > li")).toHaveCount(5);
      await pager.getByRole("button", { name: "Older activity" }).click();
      await expect(events.locator(":scope > li")).toHaveCount(1);
      await expect(
        pager.getByRole("button", { name: "Older activity" }),
      ).toBeDisabled();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      const source = await (
        await page.request.get("/api/items/346/price")
      ).json();
      expect(source.item.source_price).toBe(2);
      expect(new URL(page.url()).searchParams.get("province")).toBe("ON");
    } finally {
      seeded.restore();
    }
  });

test("missing saved capture evidence stays unrecorded, while no reference candidate is labelled honestly", async ({
  page,
}) => {
  const seeded = seedReview();
  try {
    const record = seeded.record;
    record.result.status = "checks_passed";
    record.result.issues = [];
    record.result.application.review = [];
    record.result.application.reference_status = "excluded";
    record.result.reference_classification = {
      status: "no_candidates",
      family: "",
      series: "",
    };
    delete (record.result as { detail_evidence?: unknown }).detail_evidence;
    fs.writeFileSync(seeded.file, JSON.stringify(record));
    await page.goto("/item/346?tab=analysis");
    const panel = page.getByRole("region", { name: "AI results & activity" });
    await expect(
      panel.getByText("Evidence checks passed", { exact: true }),
    ).toBeVisible();
    const stages = panel.getByRole("list", {
      name: "Analysis stages",
      exact: true,
    });
    await expect(stages.locator("li").first()).toHaveAttribute(
      "data-state",
      "waiting",
    );
    await expect(stages.locator("li").nth(1)).toHaveAttribute(
      "data-state",
      "waiting",
    );
    await expect(
      panel.locator(".item-ai-result-cards article").nth(2),
    ).toContainText("Not applied");
    await expect(stages.locator("li").nth(3)).not.toHaveAttribute(
      "data-state",
      "done",
    );
  } finally {
    seeded.restore();
  }
});

test("the analysis tab shows the clarified pricing unit and retains the original flyer reading", async ({
  page,
}) => {
  const seeded = seedReview();
  try {
    const { result } = seeded.record;
    result.fields.quantity_text = "per lb";
    result.detail_evidence.model_fields.quantity_text = "20LB+";
    Object.assign(result, {
      clarification: {
        text: "Pork shoulder, $2.3 per lb",
        at: seeded.record.updated_at,
      },
    });
    fs.writeFileSync(seeded.file, JSON.stringify(seeded.record));
    await page.goto("/item/346?province=ON&tab=analysis");
    const panel = page.getByRole("region", { name: "AI results & activity" });
    await panel.getByText("Suggested details", { exact: true }).click();
    const quantity = panel.locator("dl > div").filter({
      has: page.getByText("Quantity or pricing unit after clarification", {
        exact: true,
      }),
    });
    await expect(quantity.locator("dd")).toHaveText("per lb");
    await panel.getByText("Original AI output", { exact: true }).click();
    await expect(panel.getByText("20LB+", { exact: true })).toBeVisible();
  } finally {
    seeded.restore();
  }
});

test("saved purchase warnings do not request review or display a purchase check", async ({
  page,
}) => {
  const seeded = seedReview();
  try {
    const { result } = seeded.record;
    result.issues = ["Model repeated conditions."];
    result.application.review = ["Price basis needs confirmation for ‘Buy 2’."];
    result.fields.conditions = ["Member pricing applies"];
    fs.writeFileSync(seeded.file, JSON.stringify(seeded.record));
    await page.goto("/item/346?tab=analysis");
    const panel = page.getByRole("region", { name: "AI results & activity" });
    await expect(
      panel.getByText("Evidence checks passed", { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Review item", exact: true }),
    ).toHaveCount(0);
    await panel.getByText("Suggested details", { exact: true }).click();
    await expect(panel.getByText(/Purchase conditions \(/)).toHaveCount(0);
    await expect(panel.getByText(/All review notes/)).toHaveCount(0);
  } finally {
    seeded.restore();
  }
});
