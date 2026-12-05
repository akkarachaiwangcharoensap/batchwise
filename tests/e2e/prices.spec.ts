import { openComparisonQuantity, openItemEditor } from "./item-editor";
import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

test("invalid autosave input stays visible without writing a price", async ({
  page,
}) => {
  let writes = 0;
  page.on("request", (request) => {
    if (
      request.url().includes("/api/items/2/price") &&
      request.method() === "PUT"
    )
      writes++;
  });
  await page.goto("/item/2");
  await openItemEditor(page);
  const form = page.locator(".price-editor__form");
  await form.getByLabel("Flyer price ($)", { exact: true }).fill("0");
  await expect(form.getByRole("alert")).toContainText("Enter a positive price");
  await expect(form.getByLabel("Flyer price ($)", { exact: true })).toHaveValue(
    "0",
  );
  expect(writes).toBe(0);
  await expect(
    form.getByRole("button", { name: "Save price", exact: true }),
  ).toHaveCount(0);
});

test("shared price corrections persist and update browsing, units, benchmarks and existing watchlists", async ({
  page,
  browser,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  const reference = page.locator(".reference-context");
  await openComparisonQuantity(page);
  await reference.getByRole("radio", { name: /For the whole package/ }).check();
  await reference
    .getByLabel("Package weight or count", { exact: true })
    .fill("2");
  await reference
    .getByLabel("Package unit", { exact: true })
    .selectOption("kg");
  await expect(
    page.locator('.save-status[data-state="saved"]').last(),
  ).toBeVisible();
  await openItemEditor(page);
  const form = page.locator(".price-editor__form");
  await expect(
    form.getByLabel("Flyer price ($)", { exact: true }),
  ).toBeEnabled();
  await form.getByLabel("Flyer price ($)", { exact: true }).fill("1.50");
  const reader = await browser.newContext();
  try {
    await expect(page.locator('.save-status[data-state="saved"]')).toHaveCount(
      1,
    );
    await expect(page.locator(".detail__price")).toContainText("$1.50");
    await expect(page.locator(".detail__price .price__manual")).toContainText(
      "Manual price",
    );
    await expect(page.locator(".reference-context")).toContainText(
      "$0.75 per kg",
    );
    const other = await reader.newPage();
    await other.goto("/?q=Apples&sort=price");
    await expect(
      other.locator(".tile").first().locator(".price"),
    ).toContainText("$1.50");
    await expect(other.locator(".tile").first()).toContainText("Manual price");
    const { item } = await (await request.get("/api/items/2/price")).json();
    expect(item.source_price).toBe(2);
    expect(item.price).toBe(1.5);
    expect(item.calc_unit_price).toBeCloseTo(0.15, 10);
    expect(item.benchmark.percent_difference).toBeCloseTo(-62.5, 10);
    await page.getByRole("link", { name: /Deal watchlist/ }).click();
    await expect(page.locator(".watch-price-line")).toContainText("$1.50");
    await expect(page.locator(".watch-cost")).toContainText("$1.50");
    await expect(page.locator(".watch-price-line")).toContainText(
      "$0.75 per kg",
    );
    await page.locator(".watch-row h3 a").click();
    await openItemEditor(page);
    await expect(
      form.getByLabel("Flyer price ($)", { exact: true }),
    ).toHaveValue("1.50");
    await page
      .getByRole("button", { name: "Restore source price", exact: true })
      .click();
    await expect(page.locator(".detail__price .price__amount")).toContainText(
      "$2.00",
    );
    await expect(page.locator(".detail__price .price__manual")).toHaveCount(0);
    await expect(page.locator(".reference-context")).toContainText(
      "$1.00 per kg",
    );
    await expect(
      page.getByRole("button", { name: "Restore source price", exact: true }),
    ).toHaveCount(0);
    const db = new Database("/tmp/flyer-web-e2e/flyers.db", { readonly: true });
    expect(
      (
        db.prepare("SELECT price FROM items WHERE id=2").get() as {
          price: number;
        }
      ).price,
    ).toBe(2);
    db.close();
  } finally {
    const { item } = await (await request.get("/api/items/2/price")).json();
    if (item.price_basis === "manual")
      await request.put("/api/items/2/price", {
        data: { price: null, expected: item.price, key: item.price_key },
      });
    await reader.close();
  }
});

test("shared price endpoint rejects untrusted and stale corrections", async ({
  request,
}) => {
  const { item } = await (await request.get("/api/items/2/price")).json();
  const data = { price: 3.99, key: item.price_key, expected: null };
  expect(
    (
      await request.put("/api/items/2/price", {
        data,
        headers: { Origin: "https://evil.test" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.put("/api/items/2/price", { data: { ...data, price: -1 } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.put("/api/items/2/price", { data: { ...data, key: "[]" } })
    ).status(),
  ).toBe(409);
});

test("remote price editor retains rejected edits and never persists its token", async ({
  page,
}) => {
  const current = await (await page.request.get("/api/items/2/price")).json();
  await page.route("**/api/items/2/price", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { ...current, mode: "token" } });
    expect(route.request().headers().authorization).toBe(
      "Bearer price-test-token",
    );
    return route.fulfill({
      status: 401,
      json: { error: "Editing token rejected." },
    });
  });
  await page.goto("/item/2");
  await openItemEditor(page);
  const form = page.locator(".price-editor__form");
  await form.getByLabel("Flyer price ($)", { exact: true }).fill("3.99");
  await form
    .getByLabel("Price editing token", { exact: true })
    .fill("price-test-token");
  await expect(form.getByRole("alert")).toContainText(
    "Editing token rejected.",
  );
  await expect(form.getByLabel("Flyer price ($)", { exact: true })).toHaveValue(
    "3.99",
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      }),
    ),
  ).not.toContain("price-test-token");
});
