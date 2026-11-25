import { test, expect } from "./fixtures";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { CATEGORY_KEY_SQL } from "../../lib/category-overrides";
import { PRICE_KEY_SQL } from "../../lib/price-overrides";
import { openItemEditor } from "./item-editor";

test("product edits reach Browse and change history can be deleted without reverting them", async ({
  page,
}) => {
  test.slow();
  const id = 348;
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/item/${id}?province=ON`);
  const overview = page.getByRole("tab", { name: "Overview", exact: true });
  const ai = page.getByRole("tab", { name: "AI analysis", exact: true });
  const history = page.getByRole("tab", {
    name: "Change history",
    exact: true,
  });
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Analyze item" })).toHaveCount(
    0,
  );
  await ai.click();
  await expect(page).toHaveURL(/province=ON&tab=analysis/);
  await expect(
    page.getByRole("region", { name: "AI results & activity" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How this price compares" }),
  ).not.toBeVisible();
  await ai.press("ArrowRight");
  await expect(history).toBeFocused();
  await expect(
    page.getByText("No product changes recorded for this flyer offer."),
  ).toBeVisible();

  await openItemEditor(page);
  const editor = page.locator("#edit-item");
  const flyerDetails = editor.getByRole("region", { name: /Flyer details/ });
  await expect(
    flyerDetails.getByLabel("Flyer price ($)", { exact: true }),
  ).toHaveValue("2.00");
  await expect(
    flyerDetails.getByLabel("Product name", { exact: true }),
  ).toHaveValue("Apples 1 kg");
  await expect(
    flyerDetails.getByLabel("Flyer quantity", { exact: true }),
  ).toHaveValue("1 kg");
  await editor
    .getByLabel("Product name", { exact: true })
    .fill("Crisp red test apples");
  await expect(editor.getByLabel("Store", { exact: true })).toHaveValue(
    "Fixture Store",
  );
  await expect(editor.getByLabel("Store", { exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await editor
    .getByLabel("Description", { exact: true })
    .fill("Seasonal apples");
  await editor.getByLabel("Flyer quantity", { exact: true }).fill("500 g");
  await editor.getByRole("button", { name: "Save product details" }).click();
  await expect(
    page.getByRole("heading", { name: "Crisp red test apples" }),
  ).toBeVisible();
  await expect(page.locator(".detail__unit")).toContainText("$4.00 per kg");
  const security = await page.request.patch(`/api/items/${id}/details`, {
    headers: { Origin: "https://unrelated.example" },
    data: {},
  });
  expect(security.status()).toBe(403);
  const list = await (
    await page.request.get("/api/items?q=Crisp%20red%20test%20apples")
  ).json();
  expect(list.items.map((item: { item_id: number }) => item.item_id)).toContain(
    id,
  );

  const price = editor.getByLabel("Flyer price ($)", { exact: true });
  const writtenPrice = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/items/${id}/price`) &&
      response.request().method() === "PUT" &&
      response.ok(),
  );
  await price.fill("3.25");
  await price.press("Tab");
  await writtenPrice;
  await expect(page.locator(".detail__price")).toContainText("$3.25", {
    timeout: 10000,
  });
  await history.click();
  const timeline = page.locator(".product-history-list");
  await expect(timeline).toContainText("Apples 1 kg");
  await expect(timeline).toContainText("Crisp red test apples");
  await expect(timeline).toContainText("500 g");
  await expect(timeline).toContainText("$2.00");
  await expect(timeline).toContainText("$3.25");
  await timeline
    .getByRole("button", { name: "Delete entry", exact: true })
    .first()
    .click();
  const confirmation = page.getByRole("group", {
    name: "Confirm history deletion",
  });
  await confirmation
    .getByRole("button", { name: "Delete entry", exact: true })
    .click();
  await expect(timeline).not.toContainText("$3.25");
  await page.getByRole("button", { name: "Clear history" }).click();
  await confirmation
    .getByRole("button", { name: "Clear listed changes" })
    .click();
  await expect(
    page.getByText("No product changes recorded for this flyer offer."),
  ).toBeVisible();
  await page.reload();
  await expect(history).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("No product changes recorded for this flyer offer."),
  ).toBeVisible();
  await overview.click();
  await expect(
    page.getByRole("heading", { name: "Crisp red test apples" }),
  ).toBeVisible();
  await expect(page.locator(".detail__price")).toContainText("$3.25");
  await expect(page.locator(".detail__unit")).toContainText("$6.50 per kg");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("reopening the item editor loads the latest saved properties", async ({
  page,
}) => {
  test.slow();
  const id = 346;
  await page.goto(`/item/${id}?province=ON#edit-item`);
  await openItemEditor(page);
  const editor = page.locator("#edit-item");
  const description = editor.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  async function saveDetails(name = "Save product details") {
    const response = page.waitForResponse(
      (result) =>
        result.url().endsWith(`/api/items/${id}/details`) &&
        result.request().method() === "PATCH",
    );
    await editor.getByRole("button", { name, exact: true }).click();
    const saved = await response;
    expect(saved.ok()).toBeTruthy();
    return (await saved.json()).item;
  }
  await expect(description).toHaveValue("");
  await editor.getByRole("button", { name: "Close editor" }).click();

  const { item } = await (
    await page.request.get(`/api/items/${id}/price`)
  ).json();
  const details = {
    name: "Updated apples",
    brand: "Test orchard",
    description: "Packed in Canada\nKeep refrigerated",
  };
  const patch = await page.request.patch(`/api/items/${id}/details`, {
    data: {
      key: item.product_correction.identity,
      revision: item.product_correction.revision,
      fields: { ...details, quantity: { text: "2,5 kg", mode: "rate" } },
    },
  });
  expect(patch.ok()).toBeTruthy();
  const applied = (await patch.json()).item;
  expect(applied).toMatchObject(details);
  const previousPrice = item.price_basis === "manual" ? item.price : null;
  const previousCategory =
    item.category_basis === "manual" ? item.category : null;
  let priceSaved = false;
  let categorySaved = false;
  try {
    const price = await page.request.put(`/api/items/${id}/price`, {
      data: { key: item.price_key, expected: previousPrice, price: 4.25 },
    });
    expect(price.ok()).toBeTruthy();
    priceSaved = true;
    const category = await page.request.put(`/api/items/${id}/category`, {
      data: {
        key: item.category_key,
        expected: previousCategory,
        category: "bakery",
      },
    });
    expect(category.ok()).toBeTruthy();
    categorySaved = true;

    const refreshedDetails = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/items/${id}/details`) &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await openItemEditor(page);
    expect((await (await refreshedDetails).json()).item.description).toBe(
      details.description,
    );
    await expect(description).toHaveValue(details.description);
    await expect(
      editor.getByLabel("Product name", { exact: true }),
    ).toHaveValue(details.name);
    await expect(editor.getByLabel("Store", { exact: true })).toHaveValue(
      "Fixture Store",
    );
    await expect(
      editor.getByLabel("Flyer quantity", { exact: true }),
    ).toHaveValue("2.5 kg");
    await expect(
      editor.getByRole("combobox", {
        name: "Quantity applies to",
        exact: true,
      }),
    ).toHaveValue("rate");
    await expect(
      editor.getByLabel("Flyer price ($)", { exact: true }),
    ).toHaveValue("4.25");
    await editor.getByRole("tab", { name: "Category", exact: true }).click();
    await expect(
      editor.getByRole("combobox", { name: "Category", exact: true }),
    ).toHaveValue("bakery");

    await editor
      .getByRole("tab", { name: "Price & size", exact: true })
      .click();
    await description.fill("Updated again\nSecond line");
    expect((await saveDetails()).description).toBe(
      "Updated again\nSecond line",
    );
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await page.reload();
    await openItemEditor(page);
    await expect(description).toHaveValue("Updated again\nSecond line");
    await expect(editor.getByLabel("Store", { exact: true })).toHaveValue(
      "Fixture Store",
    );
    await description.fill("");
    expect((await saveDetails()).description).toBe("");
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await page.reload();
    await openItemEditor(page);
    await expect(description).toHaveValue("");
    expect((await saveDetails("Restore suggested details")).description).toBe(
      item.description,
    );
    await expect(
      editor.getByLabel("Product name", { exact: true }),
    ).toHaveValue(item.name);
    await expect(editor.getByLabel("Store", { exact: true })).toHaveValue(
      "Fixture Store",
    );
    await expect(
      editor.getByLabel("Flyer quantity", { exact: true }),
    ).toHaveValue("1 kg");
    await expect(
      editor.getByRole("combobox", {
        name: "Quantity applies to",
        exact: true,
      }),
    ).toHaveValue("package");
    await expect(
      editor.getByLabel("Flyer price ($)", { exact: true }),
    ).toHaveValue("4.25");
  } finally {
    if (priceSaved)
      await page.request.put(`/api/items/${id}/price`, {
        data: { key: item.price_key, expected: 4.25, price: previousPrice },
      });
    if (categorySaved)
      await page.request.put(`/api/items/${id}/category`, {
        data: {
          key: item.category_key,
          expected: "bakery",
          category: previousCategory,
        },
      });
  }
});

test("reopening preserves an unsaved draft and rejects an overlapping edit", async ({
  page,
}) => {
  const id = 345;
  const endpoint = `/api/items/${id}/details`;
  await page.goto(`/item/${id}?province=ON#edit-item`);
  await openItemEditor(page);
  const editor = page.locator("#edit-item");
  const description = editor.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  await description.fill("Unsaved draft");
  await editor.getByRole("button", { name: "Close editor" }).click();

  const { item } = await (await page.request.get(endpoint)).json();
  const other = await page.request.patch(endpoint, {
    data: {
      key: item.product_correction.identity,
      revision: item.product_correction.revision,
      fields: { description: "Saved elsewhere" },
    },
  });
  expect(other.ok()).toBeTruthy();

  await openItemEditor(page);
  await expect(description).toHaveValue("Unsaved draft");
  await editor
    .getByRole("button", { name: "Save product details", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText(
    "Someone else edited this offer",
  );
  await expect(description).toHaveValue("Unsaved draft");
  await page.reload();
  await openItemEditor(page);
  await expect(description).toHaveValue("Saved elsewhere");
});

test("manual comparison edits are recorded in the item's change history", async ({
  page,
}) => {
  await page.goto("/item/347?province=ON");
  await openItemEditor(page);
  const editor = page.locator("#edit-item");
  await editor.getByRole("radio", { name: /For the whole package/ }).check();
  await editor.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await editor.getByLabel("Package weight or count", { exact: true }).fill("4");
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible();

  const history = page.getByRole("tab", {
    name: "Change history",
    exact: true,
  });
  await history.click();
  const timeline = page.locator(".product-history-list");
  await expect(timeline).toContainText("Manual edit · Reference settings");
  await expect(timeline).toContainText("Comparison quantity");
  await expect(timeline).toContainText("4 kg");
  await expect(timeline).toContainText("Flyer size or rate");
  await expect(timeline).toContainText("Package price");

  await openItemEditor(page, "Comparison");
  await editor
    .getByRole("button", { name: "Remove reference", exact: true })
    .click();
  await history.click();
  await expect(timeline).toContainText("Reference removed");
  await page.reload();
  await expect(timeline).toContainText("Reference removed");
  await expect(timeline).toContainText("4 kg");
});

test("AI shows its evidence and the change log shows applied fields", async ({
  page,
}) => {
  const root = "/tmp/flyer-web-e2e";
  const db = new Database(path.join(root, "flyers.db"), { readonly: true });
  const source = db
    .prepare(
      `SELECT ${CATEGORY_KEY_SQL} AS key, ${PRICE_KEY_SQL} AS price_key, i.content_hash, i.price
    FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id
    WHERE i.id=349`,
    )
    .get() as {
    key: string;
    price_key: string;
    content_hash: string;
    price: number;
  };
  db.close();
  const stats = new Database(path.join(root, "statscan.db"), {
    readonly: true,
  });
  const { generation_id: generation } = stats
    .prepare("SELECT generation_id FROM ingest_runs ORDER BY id DESC LIMIT 1")
    .get() as { generation_id: string };
  stats.close();
  await page.goto("/item/349?province=ON");
  await expect(
    page.getByRole("heading", { name: "Apples 1 kg", exact: true }),
  ).toBeVisible();
  const overlay = path.join(root, "state", "product-details.json");
  const originalOverlay = fs.existsSync(overlay)
    ? fs.readFileSync(overlay, "utf8")
    : null;
  const state = JSON.parse(originalOverlay ?? '{"version":1,"offers":{}}');
  const revision = "39039039039039039039039039039039";
  const at = "2026-11-18T12:00:00Z";
  const changes = [
    {
      field: "quantity",
      before: null,
      after: "500 g",
      reason: "The flyer image and offer details agree.",
    },
  ];
  state.offers[source.key] = {
    price_key: source.price_key,
    source_hash: source.content_hash,
    revision,
    manual: {},
    ai: {
      description: "Grown in Canada",
      quantity: {
        text: "500 g",
        mode: "package",
        unit: "per_100g",
        divisor: 5,
      },
    },
    reference: {
      product_id: "21",
      series: "Apples, per kilogram",
      generation,
      unit: "per_100g",
      category: "produce",
      offer_revision: revision,
    },
    history: [{ id: revision, at, actor: "ai", changes }],
  };
  fs.writeFileSync(overlay, JSON.stringify(state));

  const directory = path.join(root, "state", "enrichment", "item-history");
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(
    directory,
    createHash("sha256").update(source.key).digest("hex") + ".json",
  );
  const original = fs.existsSync(file) ? fs.readFileSync(file) : null;
  fs.writeFileSync(
    file,
    JSON.stringify({
      identity: source.key,
      source_hash: source.content_hash,
      source_price: source.price,
      updated_at: at,
      outcome: "succeeded",
      stage: "validation",
      events: [],
      result: {
        status: "checks_passed",
        extracted_at: at,
        fields: {
          product: "Apples 1 kg",
          quantity_text: "500 g",
          price_text: "$2.00",
          category: "produce",
          conditions: [],
        },
        issues: [],
        detail_evidence: {
          verified_title: "Apples 1 kg",
          verified_price: "2.00",
          ocr_excerpt: "Apples 1 kg\nSKU: 1286624",
          conditions_complete: false,
          model_fields: {
            product: "1286624",
            conditions: [
              "Valid Nov 18, 2026 — Nov 24, 2026",
              "Valid Nov 18, 2026 — Nov 24, 2026",
            ],
          },
        },
        application: { changes, review: [] },
      },
    }),
  );
  try {
    await page.getByRole("tab", { name: "AI analysis" }).click();
    const analysis = page.getByRole("region", {
      name: "AI results & activity",
    });
    await expect(
      analysis.getByRole("heading", { name: "Analysis stages" }),
    ).toBeVisible();
    await expect(
      analysis.getByText("Read text", { exact: true }),
    ).toBeVisible();
    await expect(
      analysis.getByText("Check evidence", { exact: true }),
    ).toBeVisible();
    await expect(analysis.locator(".product-changes")).toHaveCount(0);
    const suggestion = analysis.getByText("Suggested details", { exact: true });
    await expect(suggestion.locator("..")).not.toHaveAttribute("open", "");
    await suggestion.click();
    await expect(suggestion.locator("..")).toHaveAttribute("open", "");
    await analysis.getByText("Flyer evidence & OCR", { exact: true }).click();
    await analysis.getByText("Original AI output", { exact: true }).click();
    await analysis
      .getByText("Purchase conditions (0)", { exact: true })
      .click();
    await expect(analysis).toContainText("Verified source title");
    await expect(analysis).toContainText("Original model title");
    await expect(analysis).toContainText("1286624");
    await expect(analysis).toContainText(
      "reported 2 times · excluded as a validity date",
    );
    await analysis.getByText("Show OCR excerpt", { exact: true }).click();
    await expect(analysis.getByText(/SKU: 1286624/)).toBeVisible();
    await page.getByRole("tab", { name: "Change history" }).click();
    const changesLog = page.getByRole("region", { name: "Product changes" });
    await expect(changesLog.locator(".product-changes")).toContainText("500 g");
    await expect(changesLog.locator(".product-changes")).toContainText(
      "The flyer image and offer details agree.",
    );
    await page.getByRole("tab", { name: "Overview" }).click();
    await openItemEditor(page);
    await expect(
      page.getByRole("textbox", { name: "Description", exact: true }),
    ).toHaveValue("Grown in Canada");
    await expect(
      page.getByLabel("Flyer quantity", { exact: true }),
    ).toHaveValue("500 g");
    await expect(
      page.getByRole("heading", { name: "Apples, per kilogram", exact: true }),
    ).toBeVisible();
  } finally {
    if (original) fs.writeFileSync(file, original);
    else fs.rmSync(file, { force: true });
    if (originalOverlay != null) fs.writeFileSync(overlay, originalOverlay);
    else fs.rmSync(overlay, { force: true });
  }
});
