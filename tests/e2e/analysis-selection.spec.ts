import { test, expect } from "./fixtures";
import { currentFlyerWeek } from "../../lib/flyer-history";
import type { AnalysisOverview } from "../../lib/analysis-presentation";
import type { Job } from "../../lib/types";

const defaults = ["produce", "meat", "seafood", "dairy_eggs", "canned_jarred"];
const inventory: AnalysisOverview = {
  week: currentFlyerWeek(),
  eligible: 12,
  stored: 50,
  flyers: 9,
  stores: [
    { name: "Market", offers: 6 },
    { name: "Other Store", offers: 1 },
  ],
  categories: defaults,
  excluded: {
    expired: 4,
    upcoming: 3,
    undated: 0,
    unsupported_category: 10,
    non_product: 2,
  },
  latestFetch: "2",
  resultWeek: currentFlyerWeek(),
  selectableFlyers: [
    {
      id: "1",
      merchant: "Market",
      name: "Weekly groceries",
      recent: true,
      validFrom: "2026-11-19",
      validTo: "2026-11-25",
      offersByCategory: { produce: 4, pantry: 2 },
    },
    {
      id: "2",
      merchant: "Market",
      name: "Specials",
      recent: false,
      validFrom: "2026-11-19",
      validTo: "2026-11-25",
      offersByCategory: { meat: 2 },
    },
    {
      id: "3",
      merchant: "Other Store",
      name: "Weekly groceries",
      recent: true,
      validFrom: "2026-11-19",
      validTo: "2026-11-25",
      offersByCategory: { produce: 1, pantry: 1 },
    },
    ...Array.from({ length: 6 }, (_, index) => ({
      id: String(index + 4),
      merchant: `Stored Market ${index + 4}`,
      name: "Retained weekly flyer",
      recent: false,
      validFrom: "2026-11-19",
      validTo: "2026-11-25",
      offersByCategory: { produce: 1 },
    })),
  ],
  results: Array.from({ length: 23 }, (_, index) => ({
    item_id: index + 1,
    name: `Saved offer ${index + 1}`,
    merchant: index % 2 ? "Other Store" : "Market",
    category: index % 2 ? "pantry" : "produce",
    status: "checks_passed" as const,
  })),
};
const datasets = {
  registry: [],
  datasets: { generation: "scope", statscan: null, matcher: null },
  flyers: null,
  refresh: { enabled: true, flyers: true, mode: "local", reason: "" },
  jobs: [],
  lastCheck: null,
};

for (const width of [320, 1280])
  test(`selective analysis defaults, exact scope, resume and compact results at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let job: Job | null = null;
    const requests: {
      action: string;
      selection?: { flyerIds: string[]; categories: string[] };
    }[] = [];
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: datasets }),
    );
    await page.route("**/api/enrichment/overview", (route) =>
      route.fulfill({ json: inventory }),
    );
    await page.route("**/api/datasets/flyers/**", (route) => {
      throw new Error(`Analysis fetched flyers: ${route.request().url()}`);
    });
    await page.route("**/api/enrichment", (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        requests.push(body);
        job = {
          id: "scope-run",
          dataset: "enrichment",
          status: "running",
          stage: "ocr",
          message: "Reading selected stored offers.",
          started_at: new Date().toISOString(),
          analysis_selection: body.selection ?? job?.analysis_selection,
          analysis: {
            week: currentFlyerWeek(),
            total: 4,
            completed: 1,
            checked: 1,
            flagged: 0,
            errors: 0,
            cache_hits: 0,
            elapsed_seconds: 1,
            remaining_seconds: null,
            outcome: "ocr",
          },
        };
        return route.fulfill({ status: 202, json: job });
      }
      return route.fulfill({
        json: { enabled: true, mode: "local", reason: "", job },
      });
    });
    await page.route("**/api/enrichment/cancel", (route) => {
      job = {
        ...job!,
        status: "cancelled",
        analysis: { ...job!.analysis!, outcome: "cancelled" },
      };
      return route.fulfill({ json: job });
    });
    await page.goto("/data?tab=analysis");
    await expect(page.locator(".scope-metrics dd")).toHaveText([
      "5",
      "2",
      "2",
      "50",
    ]);
    const scope = page.locator(".analysis-selection");
    const market = scope.getByRole("checkbox", {
      name: "Analyze Market flyers",
      exact: true,
    });
    await expect(market).toBeChecked({ indeterminate: true });
    await expect(
      scope.getByRole("checkbox", {
        name: "Analyze Market: Weekly groceries (1)",
        exact: true,
      }),
    ).toBeChecked();
    await expect(
      scope.getByRole("checkbox", {
        name: "Analyze Market: Specials (2)",
        exact: true,
      }),
    ).not.toBeChecked();
    await expect(
      scope
        .locator(".analysis-flyer-choices")
        .getByText("Nov 19, 2026 – Nov 25, 2026")
        .first(),
    ).toBeVisible();
    await expect(
      scope.locator('[aria-label="Default analysis categories"] input:checked'),
    ).toHaveCount(5);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({
      path: `test-results/analysis-selection-defaults-${width}.png`,
      fullPage: true,
    });
    await scope.getByRole("button", { name: "Next stores" }).click();
    await expect(
      scope.getByRole("checkbox", {
        name: "Analyze Stored Market 8 flyers",
        exact: true,
      }),
    ).not.toBeChecked();
    await scope.getByRole("button", { name: "Previous stores" }).click();
    await market.check();
    await market.uncheck();
    await scope
      .getByRole("checkbox", {
        name: "Analyze Market: Specials (2)",
        exact: true,
      })
      .check();
    await scope
      .getByText("Other categories (experimental)", { exact: true })
      .click();
    await expect(scope).toContainText("may be inaccurate or unavailable");
    await scope
      .getByRole("checkbox", { name: "Pantry staples", exact: true })
      .check();
    await expect(page.locator(".scope-metrics dd").first()).toHaveText("4");
    const pickerHeight = await scope
      .locator(".analysis-store-choices")
      .evaluate((node) => node.getBoundingClientRect().height);
    expect(pickerHeight).toBeLessThanOrEqual(420);
    await page
      .getByRole("button", { name: "Start Analysis", exact: true })
      .click();
    await expect.poll(() => requests.length).toBe(1);
    expect(new Set(requests[0].selection?.flyerIds)).toEqual(
      new Set(["2", "3"]),
    );
    expect(new Set(requests[0].selection?.categories)).toEqual(
      new Set([...defaults, "pantry"]),
    );
    await expect(
      page.locator(".analysis-selection-disclosure"),
    ).not.toHaveAttribute("open");
    await page.locator(".analysis-selection-disclosure > summary").click();
    await expect(market).toBeDisabled();
    await expect(
      scope.getByRole("checkbox", { name: "Pantry staples", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Cancel analysis", exact: true })
      .click();
    await scope.getByRole("button", { name: "Clear flyer selection" }).click();
    await expect(
      page.getByRole("button", { name: "Start Analysis", exact: true }),
    ).toBeDisabled();
    await page
      .getByText("Original selection for Resume Analysis", { exact: true })
      .click();
    await expect(page.locator(".saved-analysis-selection")).toContainText(
      "Market · Specials",
    );
    await expect(page.locator(".saved-analysis-selection")).toContainText(
      "Other Store · Weekly groceries",
    );
    const results = page.locator(".analysis-results");
    await expect(results.locator(".analysis-result-list li")).toHaveCount(5);
    const pages = results.getByRole("navigation", {
      name: "Analysis results pages",
    });
    await pages.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
      results.locator(".analysis-result-list li").first(),
    ).toContainText("Saved offer 6");
    await results
      .getByRole("combobox", { name: "Store", exact: true })
      .selectOption("Other Store");
    await expect(
      pages.getByRole("button", { name: "Previous", exact: true }),
    ).toBeDisabled();
    await expect(
      results.locator(".analysis-result-list li").first(),
    ).toContainText("Saved offer 2");
    await results
      .getByRole("combobox", { name: "Results per page", exact: true })
      .selectOption("10");
    await expect(results.locator(".analysis-result-list li")).toHaveCount(10);
    expect(
      await results
        .locator(".analysis-result-list")
        .evaluate((node) => node.getBoundingClientRect().height),
    ).toBeLessThanOrEqual(513);
    await results.getByRole("button", { name: "Clear filters" }).click();
    await results
      .getByRole("combobox", { name: "Results per page", exact: true })
      .selectOption("5");
    await page.screenshot({
      path: `test-results/analysis-selection-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("button", { name: "Resume Analysis", exact: true })
      .click();
    expect(requests[1]).toEqual({ action: "resume" });
  });

test("explicit unchecks survive overview refresh; a new fetch supplies new defaults", async ({
  page,
}) => {
  let next = structuredClone(inventory);
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: datasets }),
  );
  await page.route("**/api/enrichment/overview", (route) =>
    route.fulfill({ json: next }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: { enabled: true, mode: "local", reason: "", job: null },
    }),
  );
  await page.goto("/data?tab=analysis");
  await page.getByRole("button", { name: "Clear flyer selection" }).click();
  const refreshed = page.waitForResponse((response) =>
    response.url().endsWith("/api/enrichment/overview"),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await (await refreshed).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(page.locator(".scope-metrics dd").first()).toHaveText("0");
  next = {
    ...next,
    latestFetch: "3",
    selectableFlyers: next.selectableFlyers!.map((flyer) => ({
      ...flyer,
      recent: flyer.id === "4",
    })),
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".scope-metrics dd")).toHaveText([
    "1",
    "1",
    "1",
    "50",
  ]);
  const older = page.getByRole("checkbox", {
    name: "Analyze Stored Market 4 flyers",
    exact: true,
  });
  await expect(older).toBeChecked();
});
