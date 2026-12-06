import { savedPlan } from "./personal-data";
import { test, expect } from "./fixtures";

for (const width of [390, 1280]) {
  test(`grocery suggestions save exact offers with keyboard and pointer at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/plan");
    const input = page.getByRole("combobox", {
      name: "Add a grocery",
      exact: true,
    });
    await input.fill("Apples");
    const list = page.getByRole("listbox", {
      name: "Add a grocery suggestions",
    });
    await expect(list.getByRole("option")).toHaveCount(8);
    await expect(list.getByRole("option").first()).toContainText(
      "Fixture Store",
    );
    const previewPrice = await list
      .getByRole("option")
      .first()
      .locator(".flyer-suggestions__price")
      .innerText();
    expect(previewPrice).toMatch(/^\$\d+\.\d{2}$/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/flyer-suggestions-${width}.png`,
      fullPage: true,
    });
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(page.locator(".watch-row")).toHaveCount(1);
    expect(
      (await savedPlan(page)).lists[0].entries[0].deal!.item_id,
    ).toBeGreaterThan(0);
    expect((await savedPlan(page)).lists[0].entries[0].deal!.price).toBe(
      Number(previewPrice.replace("$", "")),
    );
    await input.fill("Apples");
    await expect(list.getByRole("option").first()).toContainText(
      "Already in this group",
    );
    await list.getByRole("option").first().click();
    await expect(page.locator(".watch-row")).toHaveCount(1);
    await page.reload();
    await expect(page.locator(".watch-row")).toHaveCount(1);
  });
}

test("header uses the same offer list and opens the selected listing with browse context", async ({
  page,
}) => {
  await page.goto("/?postal=K1N7K8&province=ON");
  await expect(page.locator(".tile")).toHaveCount(48);
  const input = page.getByRole("combobox", {
    name: "Search products",
    exact: true,
  });
  const previous = page.url();
  await input.fill("Apples");
  const list = page.getByRole("listbox", {
    name: "Search products suggestions",
  });
  await expect(list.getByRole("option")).toHaveCount(8);
  expect(page.url()).toBe(previous);
  await input.press("Escape");
  await expect(list).toHaveCount(0);
  await input.click();
  await expect(list.getByRole("option")).toHaveCount(8);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/item\/\d+\?postal=K1N7K8&province=ON/);
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(previous);
});

test("suggestions recover from source failures and reject superseded query results", async ({
  page,
}) => {
  let offline = true;
  await page.route("**/api/items?*", async (route) => {
    if (offline) {
      await route.fulfill({
        status: 503,
        json: { error: "Flyer lookup unavailable" },
      });
      return;
    }
    const query = new URL(route.request().url()).searchParams.get("q");
    if (query === "slow") {
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
    try {
      await route.continue();
    } catch {
      /* Aborted when a newer search supersedes it. */
    }
  });
  await page.goto("/plan");
  const input = page.getByRole("combobox", {
    name: "Add a grocery",
    exact: true,
  });
  await input.fill("Apples");
  await expect(
    page.locator(".flyer-suggestions").getByRole("alert"),
  ).toContainText("Flyer lookup unavailable");
  offline = false;
  await page.getByRole("button", { name: "Retry offers", exact: true }).click();
  const list = page.getByRole("listbox", { name: "Add a grocery suggestions" });
  await expect(list.getByRole("option")).toHaveCount(8);
  await input.fill("slow");
  await page.waitForRequest(
    (r) =>
      r.url().includes("/api/items?") &&
      new URL(r.url()).searchParams.get("q") === "slow",
  );
  await input.fill("no-such-product");
  await expect(
    page.getByText("No current flyer items found.", { exact: true }),
  ).toBeVisible();
  await expect(list.getByRole("option")).toHaveCount(0);
  await page.waitForTimeout(750);
  await expect(list.getByRole("option")).toHaveCount(0);
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.locator(".watch-row")).toHaveCount(1);
  expect((await savedPlan(page)).lists[0].entries[0].deal).toBe(null);
});

test("open suggestions refresh on dataset changes, focus and the shared five-minute timer", async ({
  page,
}) => {
  let revision = 1;
  await page.route("**/api/items?*", async (route) => {
    const response = await route.fetch(),
      body = await response.json();
    body.items = body.items.map((item: Record<string, unknown>) => ({
      ...item,
      price: revision,
    }));
    await route.fulfill({ response, json: body });
  });
  await page.clock.install();
  await page.goto("/plan");
  const input = page.getByRole("combobox", {
    name: "Add a grocery",
    exact: true,
  });
  await input.fill("Apples");
  const first = page
    .getByRole("listbox", { name: "Add a grocery suggestions" })
    .getByRole("option")
    .first();
  await expect(first.locator(".flyer-suggestions__price")).toHaveText("$1.00");
  revision = 3;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await expect(first.locator(".flyer-suggestions__price")).toHaveText("$3.00");
  revision = 4;
  await page.clock.setSystemTime(new Date(Date.now() + 301_000));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(first.locator(".flyer-suggestions__price")).toHaveText("$4.00");
  revision = 5;
  await page.clock.fastForward(300001);
  await expect(first.locator(".flyer-suggestions__price")).toHaveText("$5.00");
});

for (const width of [320, 1280]) {
  test(`Browse search shares header suggestions and preserves context at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?category=produce&province=ON&postal=K1N7K8&sort=price");
    await expect(page.locator(".tile")).toHaveCount(48);
    const form = page.getByRole("search", {
      name: "Filter flyer products",
      exact: true,
    });
    const input = form.getByRole("combobox", {
      name: "Filter flyer products",
      exact: true,
    });
    await expect(
      page.getByRole("combobox", { name: "Search products", exact: true }),
    ).toBeVisible();
    await input.fill("no-such-product");
    await expect(page.locator(".tile")).toHaveCount(48);
    await expect(page).not.toHaveURL(/q=/);
    const list = page.getByRole("listbox", {
      name: "Filter flyer products suggestions",
    });
    await expect(list.getByRole("option")).toHaveCount(0);
    await expect(form.getByRole("status")).toHaveText(
      "No current flyer items found.",
    );
    await form.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/q=no-such-product/);
    await expect(page).toHaveURL(/category=produce/);
    await expect(page).toHaveURL(/province=ON/);
    await expect(page).toHaveURL(/postal=K1N7K8/);
    await expect(page).toHaveURL(/sort=price/);
    await expect(page.locator(".tile")).toHaveCount(0);
    await input.fill("Apples");
    await expect(list.getByRole("option")).toHaveCount(8);
    const suggestions = await list.getByRole("option").allTextContents();
    await expect(page).toHaveURL(/q=no-such-product/);
    await input.press("ArrowDown");
    await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
    await input.press("Escape");
    await expect(list).toHaveCount(0);
    await input.press("Enter");
    await expect(page.locator(".tile")).toHaveCount(48);
    const browseUrl = page.url();
    const header = page.getByRole("combobox", {
      name: "Search products",
      exact: true,
    });
    await header.click();
    const headerList = page.getByRole("listbox", {
      name: "Search products suggestions",
    });
    await expect(headerList.getByRole("option")).toHaveCount(8);
    expect(await headerList.getByRole("option").allTextContents()).toEqual(
      suggestions,
    );
    await header.press("Escape");
    await input.click();
    await expect(list.getByRole("option")).toHaveCount(8);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({ path: `test-results/browse-search-${width}.png` });
    if (width === 320) await list.getByRole("option").first().click();
    else {
      await input.press("ArrowDown");
      await input.press("Enter");
    }
    await expect(page).toHaveURL(/\/item\/\d+\?postal=K1N7K8&province=ON/);
    await page
      .getByRole("link", { name: "Browse", exact: true })
      .first()
      .click();
    await expect(input).toHaveValue("Apples");
    await expect(page).toHaveURL(browseUrl);
    await page
      .locator(".browse-product-filter")
      .getByRole("button", { name: "Clear product filter", exact: true })
      .click();
    await expect(input).toHaveValue("");
    await expect(page).not.toHaveURL(/q=/);
    await expect(page).toHaveURL(/category=produce/);
    await expect(page.locator(".tile")).toHaveCount(48);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
}
