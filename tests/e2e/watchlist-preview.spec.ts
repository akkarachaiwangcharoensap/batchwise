import { test, expect } from "./fixtures";
import { editSavedPlan } from "./personal-data";

test("hover preview reflects saves and removals without checking current prices", async ({
  page,
}) => {
  let priceChecks = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/planner") priceChecks++;
  });
  await page.goto("/item/2");
  const trigger = page.getByRole("link", { name: /Deal watchlist/ });
  const preview = page.getByRole("region", { name: "Your watchlist" });
  await expect(preview).toBeHidden();
  await trigger.hover();
  await expect(preview).toContainText("Your watchlist is empty");
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await page.getByRole("link", { name: "Batchwise home", exact: true }).hover();
  await trigger.hover();
  await expect(preview).toBeVisible();
  await page.getByRole("link", { name: "Batchwise home", exact: true }).hover();
  await expect(preview).toBeHidden();
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await trigger.hover();
  await expect(preview.getByRole("listitem")).toHaveCount(1);
  await expect(preview).toContainText("Apples 1 kg");
  await expect(preview).toContainText("Weekly groceries");
  await expect(preview).toContainText("Qty 1 offer");
  await expect(preview).toContainText("$2.00");
  await expect(preview).toContainText("saved offer");
  await preview.getByRole("link", { name: "View full watchlist" }).hover();
  await page.waitForTimeout(250);
  await expect(preview).toBeVisible();
  await page.mouse.click(20, 200);
  await expect(preview).toBeHidden();
  await page
    .getByRole("button", {
      name: "Remove Apples 1 kg from watchlist",
      exact: true,
    })
    .click();
  await trigger.hover();
  await expect(preview).toContainText("Your watchlist is empty");
  expect(priceChecks).toBe(0);
});

test("keyboard preview supports Tab, Escape, focus dismissal and full-list navigation", async ({
  page,
}) => {
  await page.goto("/welcome");
  const trigger = page.getByRole("link", {
    name: "Deal watchlist",
    exact: true,
  });
  const preview = page.getByRole("region", { name: "Your watchlist" });
  await trigger.focus();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(
    preview.getByRole("link", { name: "View full watchlist" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(page.locator(".nav-menu > summary")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(preview).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(preview).toBeHidden();
  await trigger.focus();
  await preview.getByRole("link", { name: "View full watchlist" }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(preview).toBeHidden();
});

for (const width of [320, 390, 1280]) {
  test(`preview shows groups, purchased items and overflow at ${width}px`, async ({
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
    await editSavedPlan(page, (plan) => {
      plan.lists[0].entries[0].checked = true;
      plan.lists.push({
        id: "pantry",
        name: "Pantry",
        shoppingDay: "",
        entries: Array.from({ length: 6 }, (_, index) => ({
          id: `preview-${index}`,
          name:
            index === 0
              ? "Long grocery name with enough detail to wrap across several lines"
              : `Grocery ${index}`,
          query: "Grocery",
          amount: 2,
          unit: "kg",
          checked: false,
          deal: null,
        })),
      });
    });
    const trigger = page.getByRole("link", {
      name: "Deal watchlist, 7 items",
      exact: true,
    });
    await trigger.hover();
    const preview = page.getByRole("region", { name: "Your watchlist" });
    await expect(preview.getByRole("listitem")).toHaveCount(5);
    await expect(preview).toContainText("Purchased");
    await expect(preview).toContainText("Pantry");
    await expect(preview).toContainText("Qty 2 kg");
    await expect(preview).toContainText("+2 more in your watchlist");
    const bounds = (await preview.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(900);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/watchlist-preview-${width}.png`,
      animations: "disabled",
    });
    await page.setViewportSize({ width, height: 460 });
    const shortBounds = (await preview.boundingBox())!;
    expect(shortBounds.y + shortBounds.height).toBeLessThanOrEqual(460);
    await expect(
      preview.getByRole("link", { name: "View full watchlist" }),
    ).toBeInViewport();
  });
}

test("touch keeps one-tap access to the full watchlist", async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:3101/welcome");
  await page.getByRole("link", { name: "Deal watchlist", exact: true }).tap();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(
    page.getByRole("region", { name: "Your watchlist" }),
  ).toBeHidden();
  await context.close();
});
