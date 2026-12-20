import { test, expect } from "./fixtures";
import { personalRecord } from "./personal-data";

for (const width of [320, 1280]) {
  test(`grocery tags search independently, focus and preserve filters at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      "/?q=apples&category=produce&province=ON&postal=K1N7K8&sort=price",
    );
    await expect(page.locator(".tile")).toHaveCount(48);
    await expect(
      page.getByRole("button", { name: "Search a list", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("combobox", { name: "Filter flyer products", exact: true })
      .hover();
    await page
      .getByRole("button", { name: "Create tag for apples", exact: true })
      .click();
    const tags = page.getByRole("list", {
      name: "Groceries to search",
      exact: true,
    });
    const apples = page.getByRole("button", {
      name: "Show offers for apples",
      exact: true,
    });
    await expect(apples).toContainText("350 offers");
    const input = page.getByRole("combobox", {
      name: "Filter flyer products",
      exact: true,
    });
    await input.fill("no-such-grocery");
    await input.press("Enter");
    await expect(tags.getByRole("listitem")).toHaveCount(2);
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(page.locator(".tile")).toHaveCount(48);
    const missing = page.getByRole("button", {
      name: "Show offers for no-such-grocery",
      exact: true,
    });
    await expect(missing).toContainText("No matches");
    await missing.click();
    await expect(missing).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".tile")).toHaveCount(0);
    await expect(apples).toContainText("350 offers");
    await page
      .getByRole("button", { name: "All groceries", exact: true })
      .click();
    await expect(page.locator(".tile")).toHaveCount(48);
    await input.focus();
    await input.press("Backspace");
    const remove = page.getByRole("button", {
      name: "Remove no-such-grocery",
      exact: true,
    });
    await expect(remove).toBeFocused();
    await remove.press("Enter");
    await expect(tags.getByRole("listitem")).toHaveCount(1);
    await expect(input).toBeFocused();
    await page
      .getByRole("button", { name: "Review filters", exact: true })
      .click();
    if (width === 320) {
      await expect(
        page.getByRole("dialog", { name: "Filters", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Close filters", exact: true })
        .click();
    } else await expect(page.locator("#browse-filters")).toBeFocused();
    await input.fill(" Apples, kg, chicken breast ");
    await expect(tags.getByRole("listitem")).toHaveCount(3);
    await expect(apples).toContainText("350 offers");
    await expect(page).toHaveURL(/category=produce/);
    await expect(page).toHaveURL(/province=ON/);
    await expect(page).toHaveURL(/postal=K1N7K8/);
    await expect(page).toHaveURL(/sort=price/);
    await expect(page.locator(".tile")).toHaveCount(48);
    await page.screenshot({
      path: `test-results/grocery-search-${width}.png`,
      fullPage: true,
    });
    await page
      .locator(".browse-search")
      .screenshot({ path: `test-results/grocery-controls-${width}.png` });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("button", { name: "Clear product filter", exact: true })
      .click();
    await expect(tags).toHaveCount(0);
    await expect(page).not.toHaveURL(/product=/);
    await expect(page).toHaveURL(/category=produce/);
    await page.reload();
    await expect(input).toBeVisible();
    await expect(tags).toHaveCount(0);
  });
}

test("grocery suggestions search the draft and exact-offer Back restores tags and loaded count", async ({
  page,
}) => {
  await page.goto(
    "/?product=apples&product=missing&product_focus=missing&province=ON&postal=K1N7K8",
  );
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  await input.fill("Apples");
  const suggestions = page.getByRole("listbox", {
    name: "Filter flyer products suggestions",
  });
  await expect(suggestions.getByRole("option")).toHaveCount(8);
  await input.press("Escape");
  await page
    .getByRole("button", { name: "All groceries", exact: true })
    .click();
  await expect(page.locator(".tile")).toHaveCount(48);
  await page.getByRole("button", { name: "Show 48 more", exact: true }).click();
  await expect(page.locator(".tile")).toHaveCount(96);
  await page
    .getByRole("button", { name: "Show offers for missing", exact: true })
    .click();
  await expect(page.locator(".tile")).toHaveCount(0);
  await page
    .getByRole("button", { name: "All groceries", exact: true })
    .click();
  await expect(page.locator(".tile")).toHaveCount(48);
  await page.getByRole("button", { name: "Show 48 more", exact: true }).click();
  await expect(page.locator(".tile")).toHaveCount(96);
  const before = page.url();
  await input.click();
  await expect(suggestions.getByRole("option")).toHaveCount(8);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/item\/\d+\?postal=K1N7K8&province=ON/);
  await page.getByRole("link", { name: "Browse", exact: true }).first().click();
  await expect(page).toHaveURL(before);
  await expect(page.locator(".tile")).toHaveCount(96);
  await expect(
    page.getByRole("button", { name: "Show offers for missing", exact: true }),
  ).toContainText("No matches");
  const header = page.getByRole("combobox", {
    name: "Search products",
    exact: true,
  });
  await header.fill("apples");
  await header.press("Escape");
  await header.press("Enter");
  await expect(page).not.toHaveURL(/q=/);
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "missing",
  ]);
  await expect(header).toHaveValue("");
});

test("direct comma paste validates the whole list and leaves existing tags intact on error", async ({
  page,
}) => {
  await page.goto("/?product=apples");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  const tooManyDraft = Array.from({ length: 20 }, (_, i) => `item ${i}`).join(
    ", ",
  );
  await input.fill(tooManyDraft);
  await expect(
    page.getByRole("alert").filter({ hasText: "Search up to 20" }),
  ).toBeVisible();
  await expect(input).toHaveValue(tooManyDraft);
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
  ]);
  await input.fill("x".repeat(101));
  await input.press("Enter");
  await expect(
    page.getByRole("alert").filter({ hasText: "100 characters" }),
  ).toBeVisible();
  await input.fill("milk, decaf, chicken breast, APPLES");
  await expect(
    page
      .getByRole("list", { name: "Groceries to search" })
      .getByRole("listitem"),
  ).toHaveCount(4);
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "decaf",
    "chicken breast",
  ]);
  const invalid = await page.request.get(
    `/api/items?product=${"x".repeat(101)}`,
  );
  expect(invalid.status()).toBe(400);
  const tooMany = new URLSearchParams();
  for (let i = 0; i < 21; i++) tooMany.append("product", `grocery ${i}`);
  expect((await page.request.get(`/api/items?${tooMany}`)).status()).toBe(400);
});

test("successive grocery additions keep earlier terms and deduplicate without changing saved lists", async ({
  page,
}) => {
  await page.goto("/?product=apples");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  for (const term of ["milk", "eggs", " MILK "]) {
    await input.fill(term);
    await input.press("Enter");
  }
  const tags = page.getByRole("list", {
    name: "Groceries to search",
    exact: true,
  });
  await expect(tags.getByRole("listitem")).toHaveCount(3);
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "eggs",
  ]);
  expect(await personalRecord(page, "flyer:shopping-plan:v1")).toBeUndefined();
});

test("list search is session-only, URL overrides win and single-product clearing does not revive tags", async ({
  page,
}) => {
  await page.goto(
    "/?merchant=Fixture+Store&product=apples&product=missing&product_focus=missing",
  );
  await expect(
    page.getByRole("button", { name: "Show offers for missing", exact: true }),
  ).toContainText("No matches");
  await expect
    .poll(async () => (await personalRecord(page, "flyer:filters:v1"))?.value)
    .toBe("merchant=Fixture+Store");
  await page.goto("/");
  await expect(page).toHaveURL(
    /product=apples&product=missing&product_focus=missing/,
  );
  await expect(
    page.getByRole("button", { name: "Show offers for missing", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goto("/?q=apples");
  await expect(
    page.getByRole("combobox", { name: "Filter flyer products", exact: true }),
  ).toHaveValue("apples");
  await page
    .getByRole("button", { name: "Clear product filter", exact: true })
    .click();
  await page.reload();
  await expect(
    page.getByRole("combobox", { name: "Filter flyer products", exact: true }),
  ).toHaveValue("");
  await expect(page).not.toHaveURL(/product=/);
});

test("composition cannot commit a grocery and URL list search works with session storage blocked", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const storage = window.sessionStorage;
    Object.defineProperty(window, "sessionStorage", {
      get() {
        void storage;
        throw new Error("Storage blocked");
      },
    });
  });
  await page.goto("/?product=apples&product=missing");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  await expect(
    page.getByRole("button", { name: "Show offers for apples", exact: true }),
  ).toContainText("350 offers");
  await input.fill("milk");
  await input.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    isComposing: true,
  });
  await expect(input).toHaveValue("milk");
  await expect(
    page
      .getByRole("list", { name: "Groceries to search" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  await input.press("Enter");
  await expect(
    page
      .getByRole("list", { name: "Groceries to search" })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Show offers for milk", exact: true }),
  ).toContainText("No matches");
});

test("superseded and failed lookups never label old counts as current or failed counts as zero", async ({
  page,
}) => {
  let fail = false;
  await page.route("**/api/items?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (!params.has("product")) {
      await route.continue();
      return;
    }
    if (fail) {
      await route.fulfill({
        status: 503,
        json: { error: "Lookup unavailable" },
      });
      return;
    }
    if (params.get("merchant") === "slow")
      await new Promise((resolve) => setTimeout(resolve, 700));
    try {
      await route.continue();
    } catch {
      /* Superseded request aborted. */
    }
  });
  await page.goto("/?product=apples&merchant=slow");
  const apples = page.getByRole("button", {
    name: "Show offers for apples",
    exact: true,
  });
  await expect(apples).toContainText("Searching…");
  await page.goto("/?product=apples");
  await expect(apples).toContainText("350 offers");
  await page.waitForTimeout(800);
  await expect(apples).toContainText("350 offers");
  fail = true;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await expect(apples).toContainText("Count unavailable");
  await expect(apples).not.toContainText("No matches");
  fail = false;
  await page.evaluate(() =>
    window.dispatchEvent(new Event("flyer:datasets-changed")),
  );
  await expect(apples).toContainText("350 offers");
});

for (const width of [320, 1280]) {
  test(`commas create tags immediately and hover offers explicit tag creation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?category=produce&province=ON&postal=K1N7K8");
    const input = page.getByRole("combobox", {
      name: "Filter flyer products",
      exact: true,
    });
    await input.fill("apples");
    await input.press("Escape");
    await input.hover();
    const create = page.getByRole("button", {
      name: "Create tag for apples",
      exact: true,
    });
    await expect(create).toBeVisible();
    await expect(page).not.toHaveURL(/product=/);
    await input.press("Tab");
    await expect(create).toBeFocused();
    await create.press("Enter");
    await expect(input).toHaveValue("");
    await input.pressSequentially("missing,");
    await expect(input).toHaveValue("");
    await input.fill("chicken breast, apples");
    expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
      "apples",
      "missing",
      "chicken breast",
    ]);
    await expect(page).toHaveURL(/category=produce/);
    await expect(page.locator(".tile")).toHaveCount(48);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .locator(".browse-search")
      .screenshot({ path: `test-results/inline-grocery-${width}.png` });
  });
}

test("header comma search routes to Browse and keeps grocery tags when adding a new one", async ({
  page,
}) => {
  await page.goto("/?category=produce&province=ON&postal=K1N7K8");
  await expect(page.locator(".tile")).toHaveCount(48);
  await page.goto("/settings");
  const header = page.getByRole("combobox", {
    name: "Search products",
    exact: true,
  });
  await header.fill("apples, milk");
  await expect(page).toHaveURL(/product=apples&product=milk/);
  await expect(page).toHaveURL(/province=ON/);
  await expect(page).toHaveURL(/category=produce/);
  await header.fill("eggs");
  await page
    .getByRole("button", { name: "Create tag for eggs", exact: true })
    .click();
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "eggs",
  ]);
  await expect(header).toHaveValue("");
});

test("composition defers comma tokenization until the text is committed", async ({
  page,
}) => {
  await page.goto("/?product=apples");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  await input.evaluate((element) => {
    const field = element as HTMLInputElement;
    field.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, "milk,");
    field.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        data: ",",
        inputType: "insertCompositionText",
        isComposing: true,
      }),
    );
  });
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
  ]);
  await expect(input).toHaveValue("milk,");
  await input.dispatchEvent("compositionend", { data: "milk," });
  await expect(input).toHaveValue("");
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
  ]);
});

test("pasting a newline grocery list replaces the selected draft and creates every tag", async ({
  page,
}) => {
  await page.goto("/?q=old&province=ON");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  await input.selectText();
  await input.evaluate((element) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", "apples\r\nmilk\nchicken breast");
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: clipboard,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(input).toHaveValue("");
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "chicken breast",
  ]);
  await expect(page).toHaveURL(/province=ON/);
});

test("typing through the first comma keeps the remaining characters and exposes the contextual action", async ({
  page,
}) => {
  await page.goto("/?q=apples&province=ON");
  const input = page.getByRole("combobox", {
    name: "Filter flyer products",
    exact: true,
  });
  await input.press("End");
  await input.pressSequentially(", milk, chicken breast");
  await input.press("Escape");
  await input.press("Enter");
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "chicken breast",
  ]);
  await input.fill("eggs");
  await input.hover();
  const form = page.getByRole("search", {
    name: "Filter flyer products",
    exact: true,
  });
  await expect(
    form.getByRole("button", { name: "Create tag for eggs", exact: true }),
  ).toBeVisible();
  await form
    .locator(".flyer-suggestions")
    .screenshot({ path: "test-results/inline-create-tag.png" });
  await page.goto("/?q=apples&province=ON");
  const header = page.getByRole("combobox", {
    name: "Search products",
    exact: true,
  });
  await expect(header).toHaveValue("apples");
  await header.press("End");
  await header.pressSequentially(", milk, bread");
  await header.press("Escape");
  await header.press("Enter");
  expect(new URL(page.url()).searchParams.getAll("product")).toEqual([
    "apples",
    "milk",
    "bread",
  ]);
  for (const name of ["apples", "milk", "bread"]) {
    await page
      .getByRole("button", { name: `Remove ${name}`, exact: true })
      .click();
  }
  await input.fill(`apples${" ".repeat(110)}1 kg`);
  await input.press("Escape");
  await input.press("Enter");
  await expect(page).not.toHaveURL(/product=/);
  expect(new URL(page.url()).searchParams.get("q")).toBe("apples 1 kg");
});
