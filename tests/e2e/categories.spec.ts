import { openItemEditor } from "./item-editor";
import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

test("shared category changes persist, filter correctly and reach an independent browser", async ({
  page,
  browser,
  request,
}) => {
  // Only the isolated Playwright source fixture is changed, never the configured live DB.
  const fixture = new Database("/tmp/flyer-web-e2e/flyers.db");
  const source = fixture
    .prepare("SELECT category FROM items WHERE id=2")
    .get() as { category: string };
  const reader = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  fixture.prepare("UPDATE items SET category='uncategorized' WHERE id=2").run();
  try {
    const categoryLoaded = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/items/2/category") &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/item/2");
    await openItemEditor(page, "Category");
    await categoryLoaded;
    await expect(
      page.locator(".detail__info .tags:not(.extraction-badges)"),
    ).toContainText("Uncategorized");
    const form = page.locator(".category-editor__form");
    await expect(form.getByLabel("Category", { exact: true })).toBeEnabled();
    await expect(
      form.locator(".category-editor__selection .category-art"),
    ).toHaveAttribute("src", "/illustrations/categories/uncategorized.svg");
    await form.getByLabel("Category", { exact: true }).selectOption("bakery");
    await expect(
      form.locator(".category-editor__selection .category-art"),
    ).toHaveAttribute("src", "/illustrations/categories/bakery.svg");
    await form.screenshot({
      path: "test-results/category-editor-form-mobile.png",
    });
    await expect(
      page.locator('.save-status[data-state="saved"]'),
    ).toBeVisible();
    await expect(
      page.locator(".detail__info .tags:not(.extraction-badges)"),
    ).toContainText("Bakery (manual)");
    const other = await reader.newPage();
    await other.goto("/?category=bakery");
    await expect(other.locator(".tile")).toHaveCount(1);
    await expect(
      other.locator(".tile .tags:not(.extraction-badges)"),
    ).toContainText("Bakery (manual)");
    await expect(other.locator(".count")).toContainText("1 item");
    await other.locator(".tile__name a").click();
    await expect(
      other.locator(".detail__info .tags:not(.extraction-badges)"),
    ).toContainText("Bakery (manual)");
    await openItemEditor(other, "Category");
    await expect(
      other
        .locator(".category-editor__form")
        .getByLabel("Category", { exact: true }),
    ).toBeEnabled();
    await other
      .locator(".category-editor__form")
      .screenshot({ path: "test-results/category-editor-form-desktop.png" });
    await other
      .getByRole("button", {
        name: "Add Apples 1 kg to watchlist",
        exact: true,
      })
      .click();
    await other.getByRole("link", { name: /Deal watchlist/ }).click();
    await expect(other.locator(".watch-row .tag")).toContainText(
      "Bakery (manual)",
    );
    await expect(
      other.locator(".watch-row .tag--category .category-art"),
    ).toHaveAttribute("src", "/illustrations/categories/bakery.svg");
    await page.reload();
    await openItemEditor(page, "Category");
    await expect(
      page.locator(".detail__info .tags:not(.extraction-badges)"),
    ).toContainText("Bakery (manual)");
    await expect(form.getByLabel("Category", { exact: true })).toBeEnabled();
    await form.getByLabel("Category", { exact: true }).selectOption("auto");

    await expect(
      page.getByText("Automatic category restored.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      form.locator(".category-editor__selection .category-art"),
    ).toHaveAttribute("src", "/illustrations/categories/uncategorized.svg");
    await expect(
      page.locator(".detail__info .tags:not(.extraction-badges)"),
    ).toContainText("Uncategorized");
    await expect(
      page.locator(".detail__info .tags:not(.extraction-badges)"),
    ).not.toContainText("manual");
    await other.goto("/?category=bakery");
    await expect(other.locator(".tile")).toHaveCount(0);
    await page.screenshot({ path: "test-results/category-editor-mobile.png" });
  } finally {
    const { item } = await (await request.get("/api/items/2/category")).json();
    if (item.category_basis === "manual")
      await request.put("/api/items/2/category", {
        data: {
          key: item.category_key,
          category: null,
          expected: item.category,
        },
      });
    fixture
      .prepare("UPDATE items SET category=? WHERE id=2")
      .run(source.category);
    fixture.close();
    await reader.close();
  }
});

test("category writes reject cross-origin access, unsupported categories and stale evidence", async ({
  request,
}) => {
  const { item } = await (await request.get("/api/items/2/category")).json();
  const data = { category: "bakery", expected: null, key: item.category_key };
  expect(
    (
      await request.put("/api/items/2/category", {
        data,
        headers: { Origin: "https://evil.test" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.put("/api/items/2/category", {
        data: { ...data, category: "not-real" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.put("/api/items/2/category", {
        data: { ...data, key: "[]" },
      })
    ).status(),
  ).toBe(409);
});

test("remote category editor requests a temporary token and retains failed edits", async ({
  page,
}) => {
  const current = await (
    await page.request.get("/api/items/2/category")
  ).json();
  await page.route("**/api/items/2/category", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { ...current, mode: "token" } });
    } else {
      expect(route.request().headers().authorization).toBe(
        "Bearer edit-fixture-token",
      );
      await route.fulfill({
        status: 401,
        json: { error: "An editing token is required." },
      });
    }
  });
  await page.goto("/item/2");
  await openItemEditor(page, "Category");
  const form = page.locator(".category-editor__form");
  await form.getByLabel("Category", { exact: true }).selectOption("bakery");
  await form
    .getByLabel("Editing token", { exact: true })
    .fill("edit-fixture-token");
  await form.getByLabel("Editing token", { exact: true }).press("Enter");
  await expect(form.getByRole("alert")).toContainText(
    "An editing token is required.",
  );
  await expect(form.getByLabel("Category", { exact: true })).toHaveValue(
    "bakery",
  );
  const stored = await page.evaluate(() =>
    JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }),
  );
  expect(stored).not.toContain("edit-fixture-token");
  await page.reload();
  await openItemEditor(page, "Category");
  await expect(form.getByLabel("Editing token", { exact: true })).toHaveValue(
    "",
  );
});
