import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import {
  capturePanel,
  type CaptureItem,
  type SourceDetails,
} from "../../scripts/flyer-capture/browser";

const item: CaptureItem = {
  key: "a".repeat(64),
  item_id: 1,
  source_item_id: "123",
  source_flyer_id: "456",
  name: "Pommes 1 kg",
  merchant: "Fixture Store",
  price: 2.99,
  item_url: "https://flipp.com/en-ca/item/123",
  source_dates: { valid_from: "2026-11-12", valid_to: "2026-11-18" },
};
const details: SourceDetails = {
  id: 123,
  flyerId: 456,
  name: item.name,
  merchant: item.merchant,
  currentPrice: "2.99",
  validFrom: "2026-11-12T00:00:00Z",
  validTo: "2026-11-18T23:59:59Z",
  description: "1 kg",
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#e4eddf"/><text x="20" y="90" font-size="30">Pommes 1 kg</text><text x="20" y="150" font-size="40">$2.99</text><text x="20" y="200" font-size="20">Limit 2 packages</text></svg>`;
function fixture(
  data = details,
  extra = "",
  image = "https://f.wishabi.net/fixture.svg",
) {
  return `<!doctype html><style>
  flipp-dialog{display:block;margin:100px auto;width:850px}flipp-item-dialog{display:block;height:520px;padding:20px;border:1px solid #ccc;background:white}
  .item-info-image{width:400px;height:300px;float:left}.item-info-image img{width:400px;height:300px}
  .item-info{margin-left:420px;height:250px;overflow:auto}
  </style><flipp-dialog class="flipp-flyer-item-dialog" open><flipp-item-dialog>
  <h2 class="title">${item.name}</h2><div class="item-info-image"><img src="${image}"></div>
  <div class="item-info"><p>$2.99</p><p class="description">1 kg · Limit 2 packages</p></div>
  <flipp-flyer-item-structure-data flyer-itemdetails='${JSON.stringify(data)}'></flipp-flyer-item-structure-data>
  </flipp-item-dialog></flipp-dialog>${extra}`;
}

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(1500);
  await page.route("**/*", (route) =>
    route.request().url().endsWith("fixture.svg")
      ? route.fulfill({ contentType: "image/svg+xml", body: svg })
      : route.abort(),
  );
});

test("captures readable offer context and preserves source description with pending review", async ({
  page,
}, info) => {
  await page.setContent(fixture());
  const folder = info.outputPath("capture");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.status).toBe("captured");
  expect(result.evidence.description).toBe("1 kg");
  expect(result.evidence.conditions_complete).toBe(false);
  expect(result.evidence.review_required).toBe(true);
  const png = await fs.readFile(info.outputPath("capture", item.key + ".png"));
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  await info.attach("source-offer", { body: png, contentType: "image/png" });
});

test("expands source terms before capture", async ({ page }, info) => {
  await page.setContent(fixture(details, ""));
  await page.locator(".item-info").evaluate((node) => {
    node.insertAdjacentHTML(
      "beforeend",
      `<p>Member offer… <button class="flyer-item-show-more"
      onclick="this.parentElement.textContent='Member offer: limit 2 packages per customer.'">Show more</button></p>`,
    );
  });
  const folder = info.outputPath("capture");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.evidence.text).toContain("limit 2 packages per customer");
  expect(result.evidence.text).not.toContain("Show more");
});

test("dismisses known consent using optional cookies disabled", async ({
  page,
}, info) => {
  const consent = `<div data-cky-tag="notice" style="position:fixed;inset:0;background:white;z-index:100">
    <button data-cky-tag="settings-button" onclick="document.querySelector('[data-cky-tag=detail]').style.display='block'">Customize</button></div>
    <div data-cky-tag="detail" style="display:none;position:fixed;inset:0;background:white;z-index:101">
    <input type="checkbox" checked aria-label="Analytics">
    <button data-cky-tag="detail-save-button" onclick="if(!this.previousElementSibling.checked){this.parentElement.style.display='none';document.querySelector('[data-cky-tag=notice]').style.display='none'}">Save preferences</button></div>`;
  await page.setContent(fixture(details, consent));
  const folder = info.outputPath("capture");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.status).toBe("captured");
  await expect(
    page.getByRole("checkbox", { name: "Analytics", includeHidden: true }),
  ).not.toBeChecked();
});

test("captures all bounded scroll positions without changing the source markup", async ({
  page,
}, info) => {
  await page.setContent(fixture());
  await page.locator(".item-info").evaluate((node) => {
    for (let i = 0; i < 12; i++)
      node.insertAdjacentHTML(
        "beforeend",
        `<p>Offer condition ${i}: one package per customer.</p>`,
      );
  });
  const original = await page.locator(".item-info").textContent();
  const folder = info.outputPath("capture");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.screenshots.length).toBeGreaterThan(1);
  expect(result.screenshots.at(-1)!.scroll_top).toBeGreaterThan(0);
  expect(result.evidence.popup_scroll_complete).toBe(true);
  expect(await page.locator(".item-info").textContent()).toBe(original);
  expect((await fs.readdir(folder)).length).toBe(result.screenshots.length);
});

test("accepts a narrow readable source asset while retaining its actual dimensions", async ({
  page,
}, info) => {
  await page.route("**/narrow.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="163" height="400"><rect width="163" height="400" fill="green"/></svg>',
    }),
  );
  await page.setContent(
    fixture(details, "", "https://f.wishabi.net/narrow.svg"),
  );
  const folder = info.outputPath("capture");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.evidence.image_dimensions).toEqual({ width: 163, height: 400 });
  expect(result.evidence.review_required).toBe(true);
});

for (const scenario of [
  "wrong_item",
  "changed_price",
  "overlay",
  "clipped",
  "missing_image",
] as const) {
  test(`rejects ${scenario} without saving an evidence screenshot`, async ({
    page,
  }, info) => {
    const data = {
      ...details,
      ...(scenario === "wrong_item" ? { id: 999 } : {}),
      ...(scenario === "changed_price" ? { currentPrice: "8.99" } : {}),
    };
    let extra =
      scenario === "overlay"
        ? '<div style="position:fixed;inset:0;background:white;z-index:99">Consent or loading overlay</div>'
        : "";
    if (scenario === "clipped")
      extra = "<style>.item-info{height:20px}</style>";
    await page.setContent(
      fixture(
        data,
        extra,
        scenario === "missing_image"
          ? "https://f.wishabi.net/missing"
          : undefined,
      ),
    );
    const folder = info.outputPath("capture");
    await fs.mkdir(folder, { recursive: true });
    let failed = false;
    try {
      await capturePanel(page, item, folder, () => {});
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    expect(await fs.readdir(folder)).toEqual([]);
  });
}

test("a promotion at its own item URL never produces an OCR evidence image", async ({
  page,
}, info) => {
  const promotion = { ...item, name: "Raise the bubbly bar", price: null };
  const metadata = {
    ...details,
    name: promotion.name,
    currentPrice: null,
    displayType: 7,
  };
  await page.setContent(fixture(metadata).replace(item.name, promotion.name));
  const folder = info.outputPath("promotion");
  await fs.mkdir(folder, { recursive: true });
  await expect(capturePanel(page, promotion, folder, () => {})).rejects.toThrow(
    /promotional text|annotation/,
  );
  expect(await fs.readdir(folder)).toEqual([]);
});

test("waits briefly for a transient obstruction without modifying the source", async ({
  page,
}, info) => {
  await page.setContent(
    fixture(
      details,
      '<div id="transient" style="position:fixed;inset:0;background:white;z-index:99">Opening offer</div>',
    ),
  );
  // Keep the obstruction until identity/image checks have finished so this
  // exercises capture visibility settling rather than only page load timing.
  await page
    .locator(".item-info-image img")
    .evaluate((image: HTMLImageElement) => image.decode());
  await page.evaluate(() =>
    setTimeout(() => document.getElementById("transient")?.remove(), 500),
  );
  const folder = info.outputPath("transient");
  await fs.mkdir(folder, { recursive: true });
  const result = await capturePanel(page, item, folder, () => {});
  expect(result.status).toBe("captured");
  expect(await page.locator(".title").textContent()).toBe(item.name);
  expect(await page.locator(".item-info").textContent()).toContain(
    "Limit 2 packages",
  );
});
