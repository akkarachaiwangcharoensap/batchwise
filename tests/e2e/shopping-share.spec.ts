import { test, expect } from "./fixtures";
import { openItemEditor } from "./item-editor";
for (const width of [390, 1280]) {
  test(`shopping checklist PDF and email draft at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/plan");
    await page
      .getByLabel("Add a grocery", { exact: true })
      .fill("Berries & chèvre");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page.getByLabel("Add a grocery", { exact: true }).fill("Eggs");
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    await page
      .getByRole("checkbox", { name: "Mark Eggs as purchased", exact: true })
      .check();
    await page
      .locator("summary.disclosure-trigger")
      .filter({ hasText: "Print and share" })
      .click();
    const panel = page.getByRole("region", {
      name: "Share shopping list",
      exact: true,
    });
    const disclosure = page.locator(".shopping-share-controls");
    const summary = disclosure.locator(":scope > summary");
    await expect(disclosure).toHaveAttribute("open", "");
    await expect(summary.locator(".disclosure-hide")).toBeVisible();
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(panel).not.toBeVisible();
    await expect(summary.locator(".disclosure-show")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("1 item");
    const link = panel.getByRole("link", { name: "Email list" });
    let url = new URL((await link.getAttribute("href"))!);
    expect(url.protocol).toBe("mailto:");
    expect(url.searchParams.get("body")).toContain("Berries & chèvre");
    expect(url.searchParams.get("body")).not.toContain("Eggs");
    await panel.getByLabel("Include completed items").check();
    url = new URL((await link.getAttribute("href"))!);
    expect(url.searchParams.get("body")).toContain("[x] Eggs");
    await page.evaluate(() => {
      window.print = () => {
        document.body.dataset.printInvoked = "true";
      };
    });
    await panel
      .getByRole("button", { name: "Print / PDF", exact: true })
      .click();
    expect(await page.locator("body").getAttribute("data-print-invoked")).toBe(
      "true",
    );
    await panel.getByText("Preview shopping list", { exact: true }).click();
    await expect(panel.getByLabel("Shopping list text")).toHaveValue(
      /Berries & chèvre/,
    );
    const download = page.waitForEvent("download");
    await panel
      .getByRole("button", { name: "Download text", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "grocery-shopping-list.txt",
    );
    await page.emulateMedia({ media: "print" });
    await expect(
      page.getByRole("navigation", { name: "Main navigation" }),
    ).not.toBeVisible();
    await expect(
      page.getByRole("region", { name: "Printable shopping list" }),
    ).toBeVisible();
    await expect(page.locator(".shopping-print")).toContainText(
      "Berries & chèvre",
    );
    await expect(panel).not.toBeVisible();
    const pdf = await page.pdf({
      path: `/tmp/shopping-checklist-${width}.pdf`,
      format: "A4",
      printBackground: false,
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await page.emulateMedia({ media: "screen" });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("shopping exports include StatCan and current custom comparisons, then honor reference removal", async ({
  page,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  async function preview() {
    await page.goto("/plan");
    await page
      .locator("summary.disclosure-trigger")
      .filter({ hasText: "Print and share" })
      .click();
    await expect(
      page.getByText("Checking product references…", { exact: true }),
    ).toHaveCount(0);
    await page.getByText("Preview shopping list", { exact: true }).click();
    return page.getByLabel("Shopping list text");
  }
  let text = await preview();
  await expect(text).toHaveValue(/Reference: Statistics Canada/);
  await expect(text).toHaveValue(/Comparison: .*% below reference/);
  await expect(text).toHaveValue(/Flyer price: \$2.00/);
  await expect(text).toHaveValue(/Expires:/);
  await expect(text).not.toHaveValue(
    /Product details:|Reference area:|Source quality flags:|Retained flyer listing/,
  );
  await expect(page.locator(".shopping-print")).toContainText(
    "below reference",
  );
  const email = page.getByRole("link", { name: "Email list" });
  if (await email.count())
    expect(
      new URL((await email.getAttribute("href"))!).searchParams.get("body"),
    ).toContain("below reference");
  await page.goto("/references");
  await page
    .getByRole("button", { name: "Add custom reference", exact: true })
    .click();
  await page
    .getByLabel("Reference name", { exact: true })
    .fill("My apple estimate");
  await page.getByLabel("Average price (CAD)", { exact: true }).fill("6");
  await page
    .getByRole("button", { name: "Save custom reference", exact: true })
    .click();
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  await page.goto("/item/2");
  await openItemEditor(page, "Comparison");
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  await page.getByRole("option", { name: /My apple estimate/ }).click();
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  text = await preview();
  await expect(text).toHaveValue(/Reference: Custom estimate/);
  await expect(text).toHaveValue(/66.7% below reference/);
  const profile = await (await page.request.get("/api/user-data")).json();
  const record = profile.records.find(
    (r: { key: string }) => r.key === "flyer:custom-references:v1",
  );
  const refs = JSON.parse(record.value);
  refs[0].price = 1;
  expect(
    (
      await page.request.patch("/api/user-data", {
        data: { changes: [{ ...record, value: JSON.stringify(refs) }] },
      })
    ).ok(),
  ).toBe(true);
  text = await preview();
  await expect(text).toHaveValue(/100.0% above reference/);
  await page.goto("/item/2");
  await openItemEditor(page, "Comparison");
  await page
    .getByRole("button", { name: "Remove reference", exact: true })
    .click();
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  text = await preview();
  await expect(text).toHaveValue(/Reference: Removed by you/);
  await expect(text).not.toHaveValue(/Comparison: .*%/);
});
