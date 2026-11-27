import fs from "node:fs/promises";
import path from "node:path";
import { URL } from "node:url";
import { chromium, expect as baseExpect } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 30_000 });

// Run against a local production preview with a dedicated USER_DB. The script
// saves sample watchlist entries under a new browser profile; it never fetches
// new flyer/source data or runs analysis.
const baseURL = process.argv[2] || "http://127.0.0.1:3108";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname))
  throw new Error("Use a local preview with isolated personal-data storage.");
const destination = path.resolve(process.argv[3] || "docs/screenshots");
await fs.mkdir(destination, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL,
  viewport: { width: 1440, height: 1440 },
  deviceScaleFactor: 1,
  locale: "en-CA",
  timezoneId: "America/Toronto",
  reducedMotion: "reduce",
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const visit = (pathname) =>
  page.goto(pathname, { waitUntil: "domcontentloaded" });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

async function settleImages() {
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.waitForFunction(() =>
    Array.from(globalThis.document.images).every((img) => {
      const box = img.getBoundingClientRect();
      return (
        !img.checkVisibility() ||
        box.width === 0 ||
        box.height === 0 ||
        box.bottom <= 0 ||
        box.top >= globalThis.innerHeight ||
        box.right <= 0 ||
        box.left >= globalThis.innerWidth ||
        img.complete
      );
    }),
  );
}
async function capture(name, fullPage = false) {
  if (fullPage) {
    for (const row of await page.locator(".watch-row").all()) {
      await row.scrollIntoViewIfNeeded();
      await settleImages();
    }
    await page.evaluate(() =>
      globalThis.scrollTo({ top: 0, behavior: "instant" }),
    );
  }
  await settleImages();
  await page.screenshot({
    path: path.join(destination, name),
    animations: "disabled",
    fullPage,
  });
}

try {
  const browse = "/?period=current&category=produce&benchmark=1";
  const response = await context.request.get(
    "/api/items?category=produce&group=week&benchmark=1&limit=24",
  );
  if (!response.ok())
    throw new Error("Load flyer data before capturing screenshots.");
  const data = await response.json();
  if (!data.items?.length)
    throw new Error("No comparable produce offers available.");
  const example =
    data.items.find((item) => /apples/i.test(item.name)) || data.items[0];
  await visit(browse);
  await expect(page.locator("article.tile").first()).toBeVisible();
  await capture("browse-desktop.png");

  await visit(`/item/${example.item_id}?province=ON`);
  await expect(page.locator("main.detail h1")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How this price compares", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('section[aria-labelledby="reference-heading"]'),
  ).toHaveAttribute("aria-busy", "false");
  await page.setViewportSize({ width: 1440, height: 1100 });
  const reference = page.locator("#reference-heading");
  await reference.evaluate((node) =>
    globalThis.scrollTo({
      top: globalThis.scrollY + node.getBoundingClientRect().top - 100,
      behavior: "instant",
    }),
  );
  await capture("price-comparison.png");

  // Use ordinary UI actions so the watchlist screenshot reflects real saving.
  const examples = [
    example,
    ...data.items.filter((item) => item.item_id !== example.item_id),
  ].slice(0, 2);
  for (const item of examples) {
    await visit(`/item/${item.item_id}`);
    const add = page
      .getByRole("button", { name: /^Add .* to watchlist$/ })
      .first();
    await expect(add).toBeEnabled();
    await add.click();
    await expect(
      page.getByRole("button", { name: /^Remove .* from watchlist$/ }).first(),
    ).toBeVisible();
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
  }
  await visit("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(examples.length);
  await page.getByLabel("Add a grocery", { exact: true }).fill("Oats");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.locator(".watch-row")).toHaveCount(examples.length + 1);
  await expect(
    page.getByRole("button", { name: "Check prices", exact: true }),
  ).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator(".watch-status").first()).toContainText(
    "Active deal",
  );
  await capture("watchlist-desktop.png", true);

  await visit("/data#update");
  await expect(
    page.getByRole("heading", { name: "Where do you shop?", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Postal code", exact: true })
    .fill("K1N7K8");
  await expect(
    page.getByRole("button", { name: "Find stores & flyers", exact: true }),
  ).toBeEnabled();
  await capture("fetch-flyers.png");

  await page.setViewportSize({ width: 390, height: 1100 });
  await visit("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(examples.length + 1);
  await expect(
    page.getByRole("button", { name: "Check prices", exact: true }),
  ).toBeEnabled({ timeout: 60_000 });
  await capture("watchlist-mobile.png", true);
  if (errors.length) throw new Error(errors.join("\n"));
  await fs.writeFile(
    path.join(destination, "capture.json"),
    JSON.stringify(
      {
        captured_at: new Date().toISOString(),
        timezone: "America/Toronto",
        source:
          "Existing local flyer and monthly-average data; no source downloads during capture.",
        browse,
        comparison_item: { id: example.item_id, name: example.name },
        personal_data:
          "Sample watchlist saved to a new browser profile in isolated USER_DB.",
        files: [
          "browse-desktop.png",
          "price-comparison.png",
          "watchlist-desktop.png",
          "fetch-flyers.png",
          "watchlist-mobile.png",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  process.stdout.write(`Saved five app screenshots to ${destination}\n`);
} finally {
  await browser.close();
}
