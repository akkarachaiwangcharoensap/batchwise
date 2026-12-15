import { savedPlan, editSavedPlan } from "./personal-data";
import { openComparisonQuantity } from "./item-editor";
import { mockFlyerCatalog } from "./flyer-catalog";
import { test, expect, navigateViaHeader } from "./fixtures";
for (const width of [390, 1280]) {
  test(`watchlist groups, checklist, persistence and recovery at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/item/2");
    await page
      .getByRole("button", {
        name: "Add Apples 1 kg to watchlist",
        exact: true,
      })
      .click();
    await page.getByRole("link", { name: /Deal watchlist/ }).click();
    await expect(page.locator(".watch-row")).toHaveCount(1);
    await expect(page.locator(".watch-status")).toContainText("Active deal");
    await page
      .getByRole("checkbox", { name: "Mark Apples 1 kg as purchased" })
      .check();
    await page.reload();
    await expect(
      page.getByRole("checkbox", { name: "Mark Apples 1 kg as needed" }),
    ).toBeChecked();
    await page.getByText("New group", { exact: true }).click();
    await page.getByLabel("New group name").fill("Essentials");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator(".watch-group-heading")).toContainText(
      "Essentials",
    );
    await page
      .getByRole("combobox", { name: "Add a grocery", exact: true })
      .fill("Milk");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page.getByText("Group settings", { exact: true }).click();
    await page.getByLabel("Group name", { exact: true }).fill("Pantry");
    await expect(page.locator(".watch-group-heading h2")).toHaveText("Pantry");
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: "Delete group, keep items" })
      .click();
    await expect(page.locator(".watch-row")).toHaveCount(2);
    const apple = page.locator(".watch-row").filter({ hasText: "Apples 1 kg" });
    await apple
      .getByRole("button", { name: "Remove Apples 1 kg", exact: true })
      .click();
    await expect(page.locator(".watch-row")).toHaveCount(1);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator(".watch-row")).toHaveCount(2);
    await page.route("**/api/planner", (r) => r.abort());
    await page
      .getByRole("button", { name: "Check prices", exact: true })
      .click();
    await expect(page.locator(".watch-page").getByRole("alert")).toContainText(
      "saved items are safe",
    );
    await expect(page.locator(".watch-row")).toHaveCount(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/watchlist-${width}.png`,
      fullPage: true,
    });
  });
}
test("location save is independent of refresh and retains filters", async ({
  page,
}) => {
  await mockFlyerCatalog(page);
  const status = {
    registry: [],
    datasets: { generation: "x", statscan: null, matcher: null },
    flyers: null,
    refresh: { enabled: true, flyers: true, mode: "local", reason: "" },
    jobs: [],
    lastCheck: null,
  };
  await page.route("**/api/datasets", (r) => r.fulfill({ json: status }));
  let calls = 0;
  await page.route("**/api/datasets/flyers/refresh", (r) => {
    calls++;
    expect(r.request().postDataJSON()).toEqual({
      force: false,
      postal: "K1A0B1",
      flyerIds: ["1"],
    });
    return r.fulfill({
      status: 202,
      json: {
        id: "test-job",
        dataset: "flyers",
        status: "done",
        message: "Flyers refreshed",
      },
    });
  });
  await page.goto("/?q=apples&sort=price");
  await navigateViaHeader(page, "Settings");
  await page.getByLabel("Flyer postal code").fill("K1A 0B1");
  await page
    .getByRole("button", { name: "Save location", exact: true })
    .click();
  await expect(
    page.getByText(
      "Location updated: K1A0B1. New flyers have not been downloaded.",
    ),
  ).toBeVisible();
  expect(calls).toBe(0);
  await page
    .getByRole("link", { name: "Update flyers for this location" })
    .click();
  await page
    .getByRole("button", { name: "Find stores & flyers", exact: true })
    .click();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await page.getByRole("button", { name: "Continue to flyers" }).click();
  await page.getByRole("button", { name: "Review 1 flyer" }).click();
  await page
    .getByRole("button", { name: "Fetch selected flyers (1)", exact: true })
    .click();
  expect(calls).toBe(1);
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(/postal=K1A0B1/);
  await expect(page).toHaveURL(/sort=price/);
});

test("new flyer match keeps original snapshot; ambiguous products need manual selection", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await editSavedPlan(page, (p) => {
    Object.assign(p.lists[0].entries[0].deal!, {
      brand: "Orchard",
      storage: "fresh",
      calc_basis: "package size '1 kg'",
      valid_to: "2020-01-01",
    });
  });
  let ambiguous = false;
  await page.route("**/api/planner", async (r) => {
    const p = await savedPlan(page);
    const e = p.lists[0].entries[0];
    const candidate = {
      ...e.deal,
      item_id: 999,
      price: 1,
      valid_from: "2020-01-01",
      valid_to: "2099-01-01",
      brand: ambiguous ? "Different brand" : "Orchard",
    };
    await r.fulfill({
      json: {
        results: { [e.id]: { items: [candidate], truncated: false } },
        saved: [],
        stores: [],
      },
    });
  });
  await page.getByRole("link", { name: /Deal watchlist/ }).click();
  await expect(page.locator(".watch-status")).toContainText(
    "Matching product · new flyer",
  );
  expect((await savedPlan(page)).lists[0].entries[0].deal!.item_id).toBe(2);
  ambiguous = true;
  await page.getByRole("button", { name: "Check prices", exact: true }).click();
  await expect(page.locator(".watch-status")).toContainText("Expired deal");
  await page.getByText("Compare other offers", { exact: true }).click();
  await page.getByRole("button", { name: "Use this deal" }).click();
  expect((await savedPlan(page)).lists[0].entries[0].deal!.item_id).toBe(999);
});

test("Browse saves directly into a chosen group and confirms the destination", async ({
  page,
}) => {
  await page.goto("/plan");
  await page.getByText("New group", { exact: true }).click();
  await page.getByLabel("New group name").fill("Stock up");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  const tile = page.locator(".tile").first();
  await tile
    .getByRole("combobox", { name: /^Save .* to group$/ })
    .selectOption({ label: "Weekly groceries" });
  await expect(tile.getByRole("status")).toContainText(
    "Saved to Weekly groceries.",
  );
  await page.getByRole("link", { name: /Deal watchlist/ }).click();
  await expect(page.locator(".watch-group-heading")).toContainText(
    "Weekly groceries",
  );
  await expect(page.locator(".watch-row")).toHaveCount(1);
  const row = page.locator(".watch-row");
  await row
    .getByRole("combobox", { name: /^Group for / })
    .selectOption({ label: "Stock up" });
  await expect(page.locator(".watch-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Stock up 1", exact: true }).click();
  await expect(page.locator(".watch-row")).toHaveCount(1);
});

test("watchlist uses current edited flyer facts and saved price details, including after reload", async ({
  page,
}) => {
  await page.goto("/item/2");
  const panel = page.locator(".reference-context");
  await openComparisonQuantity(page);
  await panel.getByRole("radio", { name: /For the whole package/ }).check();
  await panel.getByLabel("Package weight or count", { exact: true }).fill("2");
  await panel.getByLabel("Package unit", { exact: true }).selectOption("kg");
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible();
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await page.getByRole("link", { name: /Deal watchlist/ }).click();
  const row = page.locator(".watch-row");
  await expect(row.locator(".watch-price-line")).toContainText("$1.00 per kg");
  await row
    .getByLabel("Quantity unit for Apples 1 kg", { exact: true })
    .selectOption("kg");
  const quantity = row.getByLabel("Quantity for Apples 1 kg", { exact: true });
  await quantity.fill("3");
  await quantity.press("Enter");
  await expect(row.locator(".watch-cost")).toContainText("$4.00");
  await row.getByText("Price breakdown", { exact: true }).click();
  await expect(row.locator(".watch-breakdown")).toContainText("$2.00 for 2 kg");
  await expect(row.locator(".watch-breakdown")).toContainText(
    "2 flyer offers × $2.00 = $4.00",
  );
  await expect(row.getByLabel("Search for deals", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    row.getByRole("button", { name: "Edit item", exact: true }),
  ).toHaveCount(0);
  await expect(row.getByRole("link", { name: /Edit item/ })).toHaveCount(0);
  await page.reload();
  await expect(row.locator(".watch-price-line")).toContainText("$1.00 per kg");
  await expect(row.locator(".watch-cost")).toContainText("$4.00");
  await page.getByLabel("What Check prices does", { exact: true }).click();
  await expect(page.getByRole("tooltip")).toContainText(
    "flyer data already available",
  );
  // A locally revised source row should take precedence over the saved snapshot.
  await page.route("**/api/planner", async (r) => {
    const response = await r.fetch(),
      body = await response.json();
    body.saved = body.saved.map((i: Record<string, unknown>) => ({
      ...i,
      price: 6,
      calc_unit_price: 0.3,
      calc_basis: "package size '2 kg'",
    }));
    Object.values(body.results).forEach((result) => {
      const value = result as { items: Record<string, unknown>[] };
      value.items = value.items.map((i) =>
        i.item_id === 2
          ? {
              ...i,
              price: 6,
              calc_unit_price: 0.3,
              calc_basis: "package size '2 kg'",
            }
          : i,
      );
    });
    await r.fulfill({ response, json: body });
  });
  await page.getByRole("button", { name: "Check prices", exact: true }).click();
  await expect(row.locator(".watch-price-line")).toContainText("$6.00");
  await expect(row.locator(".watch-price-line")).toContainText("$3.00 per kg");
  await expect(row.locator(".watch-price-line")).not.toContainText(
    "your price details",
  );
  await page.getByLabel("What Check prices does", { exact: true }).click();
  await row.getByText("Price breakdown", { exact: true }).click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/watchlist-edited-${width}.png`,
      fullPage: true,
    });
  }
});

test("Browse search suggests offers but waits for submission to filter results", async ({
  page,
}) => {
  await page.goto("/?province=ON&category=produce");
  await expect(page.locator(".tile")).toHaveCount(48);
  const search = page.getByRole("combobox", {
    name: "Search products",
    exact: true,
  });
  let requests = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/items?")) requests++;
  });
  const before = page.url();
  await search.pressSequentially("no-such-product", { delay: 80 });
  await page.waitForTimeout(400); // Longer than the removed keystroke debounce.
  expect(page.url()).toBe(before);
  expect(requests).toBeGreaterThan(0);
  await expect(
    page.getByText("No current flyer items found.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".tile")).toHaveCount(48);
  await page
    .getByRole("search", { name: "Search products", exact: true })
    .getByRole("button", { name: "Search", exact: true })
    .click();
  await expect(page).toHaveURL(/q=no-such-product/);
  await expect(page).toHaveURL(/province=ON/);
  await expect(page.locator(".tile")).toHaveCount(0);
  await search.fill("");
  await search.press("Enter");
  await expect(page.locator(".tile")).toHaveCount(48);
});
