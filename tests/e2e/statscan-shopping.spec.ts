import fs from "node:fs/promises";
import { test, expect } from "./fixtures";

for (const width of [320, 1280]) {
  test(`select, retain, download and print standalone StatCan references at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/trends?geography=6");
    const checkbox = page.getByRole("checkbox", {
      name: /Add Apples.*to shopping references/,
    });
    await expect(checkbox).toBeEnabled();
    await checkbox.focus();
    await page.keyboard.press("Space");
    await expect(checkbox).toBeChecked();
    const panel = page.getByRole("region", {
      name: "Your shopping references",
      exact: true,
    });
    await expect(panel.locator(".statscan-row-price strong")).toHaveText(
      "$4.00 per kg",
    );
    await expect(panel).toContainText("$1.81 per lb");
    await expect(
      panel.getByText("1 product selected · Ontario · Latest available · CAD"),
    ).toBeVisible();
    await expect(
      panel.locator(".statscan-reference-heading img"),
    ).toHaveAttribute("src", "/illustrations/categories/produce.svg");
    await panel.getByText("Source details", { exact: true }).click();
    await expect(
      panel.getByRole("link", { name: "Source table", exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByText(/Source members:|Product notes: 3/),
    ).toHaveCount(0);
    await panel.getByText("Source details", { exact: true }).click();
    await expect
      .poll(async () => {
        const body = await (await page.request.get("/api/user-data")).json();
        return body.records.find(
          (r: { key: string }) => r.key === "flyer:statscan-list:v1",
        )?.value;
      })
      .toBe('["21"]');
    await page
      .getByRole("searchbox", { name: "Search Statistics Canada products" })
      .fill("no-such-product");
    await page
      .getByRole("search", { name: "Search Statistics Canada", exact: true })
      .getByRole("button", { name: "Search", exact: true })
      .click();
    await expect(page.getByText(/No products match this search/)).toBeVisible();
    await expect(panel).toContainText("1 product selected");
    await page.reload();
    await expect(panel.locator(".statscan-row-price strong")).toHaveText(
      "$4.00 per kg",
    );
    await page.getByRole("link", { name: "Clear search", exact: true }).click();
    await expect(checkbox).toBeChecked();
    await panel.getByText("Preview list", { exact: true }).click();
    const text = await panel
      .getByRole("textbox", { name: "Shopping reference list text" })
      .inputValue();
    expect(text).toContain("Statistics Canada Open Licence");
    expect(text).toContain("include sales and promotions");
    expect(text).toMatch(/Apples, per kilogram — \$4.00 per kg/);
    expect(text).not.toMatch(/Source members:|Imported:/);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            document.body.dataset.copiedList = value;
          },
        },
      });
    });
    await panel.getByRole("button", { name: "Copy list", exact: true }).click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-copied-list",
      text,
    );
    const downloaded = page.waitForEvent("download");
    await panel
      .getByRole("button", { name: "Download text", exact: true })
      .click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe("statscan-shopping-references.txt");
    expect(await fs.readFile((await file.path())!, "utf8")).toBe(text);
    const email = panel.getByRole("link", { name: "Email list", exact: true });
    await expect(email).toBeVisible();
    const draft = new URL((await email.getAttribute("href"))!);
    expect(draft.protocol).toBe("mailto:");
    expect(draft.pathname).toBe("");
    expect(draft.searchParams.get("subject")).toBe(
      "Statistics Canada shopping references",
    );
    expect(draft.searchParams.get("body")).toBe(text);
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printInvoked = "true";
      };
    });
    await panel
      .getByRole("button", { name: "Print / PDF", exact: true })
      .click();
    await expect(page.locator("body")).toHaveAttribute(
      "data-print-invoked",
      "true",
    );
    await page.emulateMedia({ media: "print" });
    await expect(panel).not.toBeVisible();
    await expect(page.locator(".trends-workspace")).not.toBeVisible();
    const print = page.getByRole("region", {
      name: "Printable Statistics Canada references",
    });
    await expect(print).toBeVisible();
    await expect(print).toContainText("$4.00 per kg");
    await expect(print).toContainText("Store price / notes");
    const pdf = await page.pdf({ format: "A4" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await page.emulateMedia({ media: "screen" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.screenshot({
      path: `test-results/statscan-shopping-${width}.png`,
      fullPage: true,
    });
    await panel
      .getByRole("button", { name: /Remove Apples.*from shopping references/ })
      .click();
    await expect(panel).toContainText("0 products selected");
    await expect(checkbox).not.toBeChecked();
    await expect(
      panel.getByRole("button", { name: "Download text" }),
    ).toHaveCount(0);
  });
}

test("shopping references survive catalogue paging and support explicit removal of missing products", async ({
  page,
}) => {
  const catalog = await (
    await page.request.get("/api/statscan/products")
  ).json();
  await page.route("**/api/statscan/products?*", (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset") || 0,
    );
    return route.fulfill({
      json: {
        ...catalog,
        total: 30,
        offset,
        products: [
          {
            ...catalog.products[0],
            product_id: offset ? "999" : "21",
            original_label: offset
              ? "Unavailable example"
              : catalog.products[0].original_label,
          },
        ],
      },
    });
  });
  await page.goto("/trends?geography=6");
  await page.getByRole("checkbox").check();
  await page
    .getByRole("navigation", { name: "Product result pages" })
    .getByRole("link", { name: "Next", exact: true })
    .click();
  await page
    .getByRole("checkbox", {
      name: "Add Unavailable example to shopping references",
      exact: true,
    })
    .check();
  const panel = page.getByRole("region", { name: "Your shopping references" });
  await expect(panel).toContainText("2 products selected");
  await expect(panel).toContainText("Unavailable product 999");
  await expect(panel).toContainText("Reference price unavailable");

  await panel
    .getByRole("button", {
      name: "Remove Unavailable product 999 from shopping references",
    })
    .click();
  await expect(panel).toContainText("1 product selected");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
});

test("list failures, source changes and superseded geography requests never export stale values", async ({
  page,
}) => {
  await page.goto("/trends?geography=6");
  await page.getByRole("checkbox").check();
  const panel = page.getByRole("region", { name: "Your shopping references" });
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$4.00 per kg",
  );
  let failed = true;
  await page.route("**/api/statscan/list?*", async (route) => {
    if (failed)
      return route.fulfill({
        status: 503,
        json: { error: "Reference data unavailable. Retry." },
      });
    const response = await route.fetch();
    return route.fulfill({
      response,
      json: { ...(await response.json()), source: { generation: "changed" } },
    });
  });
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("11");
  await expect(panel.getByRole("alert")).toContainText(
    "Reference data unavailable",
  );
  await expect(
    panel.getByRole("button", { name: "Download text" }),
  ).toHaveCount(0);
  await expect(panel).not.toContainText("$4.00");
  await expect(
    panel.getByRole("button", {
      name: "Remove Apples, per kilogram from shopping references",
    }),
  ).toBeVisible();

  await page
    .getByRole("searchbox", { name: "Search Statistics Canada products" })
    .fill("beef");
  await page
    .getByRole("search", { name: "Search Statistics Canada", exact: true })
    .getByRole("button", { name: "Search", exact: true })
    .click();
  await expect(page.getByText(/No products match this search/)).toBeVisible();
  await page.reload();
  await expect(panel.getByRole("alert")).toContainText(
    "Your selection is saved",
  );
  await expect(
    panel.getByRole("button", {
      name: "Remove Apples, per kilogram from shopping references",
    }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Remove product 21" }),
  ).toHaveCount(0);
  failed = false;
  await panel
    .getByRole("button", { name: "Retry shopping references" })
    .click();
  await expect(panel.getByRole("alert")).toContainText("source changed");
  await page.unroute("**/api/statscan/list?*");
  await panel
    .getByRole("button", { name: "Retry shopping references" })
    .click();
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$4.50 per kg",
  );
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/statscan/list?*geography=6", async (route) => {
    const response = await route.fetch();
    await held;
    try {
      await route.fulfill({ response });
    } catch {
      /* Request superseded. */
    }
  });
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("6");
  await expect(
    panel.getByRole("button", { name: "Download text" }),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("11");
  release();
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$4.50 per kg",
  );
  await expect(panel).not.toContainText("$4.00");
});

test("category search preserves viewed prices and reloads only on request", async ({
  page,
}) => {
  await page.clock.install();
  let reads = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/statscan/")) reads++;
  });
  await page.goto("/trends?geography=6&product=21");
  const historyPrice = page.locator(".trends-latest strong");
  await expect(historyPrice).toHaveText("$4.00 per kg");
  await page.getByRole("checkbox", { name: /Add Apples/ }).check();
  const review = page.getByRole("region", { name: "Your shopping references" });
  await expect(
    review.getByRole("button", { name: "Download text" }),
  ).toBeVisible();
  const beforeIdle = reads;
  await page.clock.fastForward(65_000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("flyer:datasets-changed"));
  });
  await expect(historyPrice).toHaveText("$4.00 per kg");
  await expect(
    review.getByRole("button", { name: "Download text" }),
  ).toBeVisible();
  expect(reads).toBe(beforeIdle);

  const category = page.getByRole("combobox", { name: "Product category" });
  await category.selectOption("produce");
  await expect(page).toHaveURL(/category=produce/);
  await expect(page.locator(".trends-products a")).toHaveCount(1);
  await expect(historyPrice).toHaveText("$4.00 per kg");
  await expect(
    review.getByRole("button", { name: "Download text" }),
  ).toBeVisible();
  expect(reads).toBe(beforeIdle + 1);

  await page.getByRole("button", { name: "Reload prices" }).click();
  await expect.poll(() => reads).toBe(beforeIdle + 4);
  await expect(historyPrice).toHaveText("$4.00 per kg");
  await expect(
    review.getByRole("button", { name: "Download text" }),
  ).toBeVisible();
});

test("exact month and province reach the chart and concise list without a fallback", async ({
  page,
  request,
}) => {
  const catalog = await (await request.get("/api/statscan/products")).json();
  const year = catalog.referenceMonths.at(-1).slice(0, 4);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/trends?geography=6&product=21");
  await page.getByRole("checkbox", { name: /Add Apples/ }).check();
  const month = page.getByRole("combobox", { name: "Reference month" });
  const panel = page.getByRole("region", { name: "Your shopping references" });
  const headline = page.locator(".trends-latest strong");
  await month.selectOption(`${year}-01`);
  await expect(page).toHaveURL(new RegExp(`month=${year}-01`));
  await expect(headline).toHaveText("$3.10 per kg");
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$3.10 per kg",
  );
  await panel.getByText("Preview list", { exact: true }).click();
  const preview = panel.getByRole("textbox", {
    name: "Shopping reference list text",
  });
  await expect(preview).toHaveValue(
    new RegExp(`Ontario · January ${year} · CAD`),
  );
  await expect(preview).not.toHaveValue(/Older reference|Source members/);

  await month.selectOption(`${year}-05`);
  await expect(headline).toHaveText("No usable price");
  await expect(
    panel.getByText("Reference price unavailable", { exact: true }),
  ).toBeVisible();
  await expect(panel.locator(".statscan-row-price")).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Price geography" })
    .selectOption("11");
  await expect(headline).toHaveText("$3.50 per kg");
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$3.50 per kg",
  );
  await page.reload();
  await expect(month).toHaveValue(`${year}-05`);
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$3.50 per kg",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await month.selectOption("");
  await expect(headline).toHaveText("$4.50 per kg");
  await expect(panel.locator(".statscan-row-price strong")).toHaveText(
    "$4.50 per kg",
  );
});

test("long lists keep the email link and include the complete export", async ({
  page,
}) => {
  const longLabel = "Extended product description, ".repeat(45);
  await page.route("**/api/statscan/list?*", async (route) => {
    const response = await route.fetch();
    const list = await response.json();
    list.entries[0].product.original_label = longLabel;
    await route.fulfill({ response, json: list });
  });
  await page.goto("/trends?geography=6");
  await page.getByRole("checkbox", { name: /Add Apples/ }).check();
  const panel = page.getByRole("region", { name: "Your shopping references" });
  const email = panel.getByRole("link", { name: "Email list", exact: true });
  await expect(email).toBeVisible();
  const href = (await email.getAttribute("href"))!;
  expect(href.length).toBeGreaterThan(1800);
  const draft = new URL(href);
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download text" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("statscan-shopping-references.txt");
  const body = await fs.readFile((await file.path())!, "utf8");
  expect(draft.searchParams.get("body")).toBe(body);
  expect(body).toContain(longLabel);
  expect(body).toContain("Statistics Canada Open Licence");
});
