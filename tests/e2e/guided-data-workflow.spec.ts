import { test, expect } from "./fixtures";
import type { AnalysisOverview } from "../../lib/analysis-presentation";
import type { Job } from "../../lib/types";
import { currentFlyerWeek } from "../../lib/flyer-history";

const datasets = {
  registry: [],
  datasets: { generation: "guided", statscan: null, matcher: null },
  flyers: null,
  refresh: {
    enabled: true,
    flyers: false,
    flyersPostal: true,
    mode: "local",
    reason: "",
  },
  jobs: [],
  lastCheck: null,
};
const catalog = {
  locations: ["K1A0B1"],
  flyers: [
    {
      id: "1",
      store: "market",
      merchant: "Market",
      name: "This week",
      validFrom: "2026-11-19",
      validTo: "2026-11-25",
      logoUrl: "https://example.test/logo.svg",
    },
    {
      id: "2",
      store: "market",
      merchant: "Market",
      name: "Next week",
      validFrom: "2098-01-02",
      validTo: "2098-01-08",
    },
    {
      id: "3",
      store: "other",
      merchant: "Other Store",
      name: "Weekly",
      validFrom: null,
      validTo: null,
    },
  ],
};
const overview: AnalysisOverview = {
  week: currentFlyerWeek(),
  eligible: 10,
  stored: 20,
  flyers: 3,
  stores: [
    { name: "Market", offers: 6, logoUrl: "https://example.test/logo.svg" },
    { name: "Other Store", offers: 4 },
  ],
  categories: ["produce", "meat"],
  excluded: {
    expired: 4,
    upcoming: 2,
    undated: 1,
    unsupported_category: 2,
    non_product: 1,
  },
  resultWeek: currentFlyerWeek(),
  results: [
    {
      item_id: 344,
      name: "Apples 1 kg",
      merchant: "Market",
      category: "produce",
      status: "checks_passed",
    },
    {
      item_id: 345,
      name: "Chicken",
      merchant: "Other Store",
      category: "meat",
      status: "needs_review",
    },
    {
      item_id: 346,
      name: "Pears",
      merchant: "Market",
      category: "produce",
      status: "failed",
    },
    {
      item_id: 347,
      name: "Promotion",
      merchant: "Other Store",
      category: "produce",
      status: "skipped",
    },
  ],
};
const savedJob: Job = {
  id: "12345678-1234-1234-1234-123456789abc",
  dataset: "enrichment",
  status: "cancelled",
  stage: "cancelled",
  message: "Completed work saved.",
  started_at: new Date().toISOString(),
  analysis: {
    week: currentFlyerWeek(),
    total: 10,
    completed: 4,
    checked: 1,
    flagged: 1,
    errors: 1,
    skipped_count: 3,
    cache_hits: 2,
    elapsed_seconds: 30,
    remaining_seconds: null,
    outcome: "cancelled",
  },
  events: [
    {
      at: "2026-11-25T12:00:00Z",
      stage: "validation",
      message: "raw-technical-marker: extracted, evidence checks passed.",
      item_id: 344,
      name: "Apples 1 kg",
      merchant: "Market",
    },
  ],
};

for (const width of [320, 1280]) {
  test(`four steps fetch exactly the reviewed choices and remember the area at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const requests: unknown[] = [];
    let discovered = 0;
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: datasets }),
    );
    await page.route("**/api/enrichment", (route) =>
      route.fulfill({
        json: { enabled: true, mode: "local", reason: "", job: null },
      }),
    );
    await page.route("https://example.test/logo.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><text x="1" y="24">M</text></svg>',
      }),
    );
    await page.route("**/api/datasets/flyers/catalog?*", (route) => {
      discovered++;
      expect(new URL(route.request().url()).searchParams.get("postal")).toBe(
        "K1A0B1",
      );
      return route.fulfill({ json: catalog });
    });
    await page.route("**/api/datasets/flyers/refresh", (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({
        status: 202,
        json: {
          id: "fetched",
          dataset: "flyers",
          status: "done",
          stage: "done",
          message: "Selected flyers saved.",
        },
      });
    });
    const from = "/?q=milk&merchant=BrowseOnly&province=ON";
    await page.goto(`/data?from=${encodeURIComponent(from)}`);
    await expect(
      page.getByRole("heading", { name: "Analyze weekly flyer offers" }),
    ).not.toBeVisible();
    expect(discovered).toBe(0);
    await page.getByLabel("Postal code", { exact: true }).fill("K1A 0B1");
    await page.getByRole("button", { name: "Find stores & flyers" }).click();
    await expect(
      page.getByRole("heading", { name: "Choose your stores" }),
    ).toBeFocused();
    await expect(page.locator(".store-choice")).toHaveCount(2);
    await page.getByRole("checkbox", { name: /Market/ }).check();
    expect(requests).toEqual([]);
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await expect(
      page.locator(".flyer-choice").getByText("Upcoming", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Jan 2, 2098 – Jan 8, 2098")).toBeVisible();
    await page
      .getByRole("checkbox", { name: "Market: Next week (2)" })
      .uncheck();
    await page.getByRole("button", { name: "Review 1 flyer" }).click();
    await expect(page.locator(".fetch-review li")).toHaveCount(1);
    await expect(page.locator(".fetch-review")).toContainText("This week");
    await expect(page.locator(".fetch-review")).not.toContainText("Next week");
    expect(requests).toEqual([]);
    await page
      .getByRole("button", { name: "Fetch selected flyers (1)" })
      .click();
    await expect
      .poll(() => requests)
      .toEqual([{ force: false, postal: "K1A0B1", flyerIds: ["1"] }]);
    await expect(
      page.getByRole("link", { name: "Browse offers", exact: true }),
    ).toHaveAttribute("href", from);
    await page.reload();
    await expect(page.getByLabel("Postal code", { exact: true })).toHaveValue(
      "K1A0B1",
    );
    await page.getByRole("button", { name: "Find stores & flyers" }).click();
    await expect(page.getByRole("checkbox", { name: /Market/ })).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: /Other Store/ }),
    ).not.toBeChecked();
    await page.getByRole("button", { name: "Continue to flyers" }).click();
    await expect(
      page.getByRole("checkbox", { name: "Market: This week (1)" }),
    ).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: "Market: Next week (2)" }),
    ).not.toBeChecked();
    await page.screenshot({
      path: `test-results/guided-flyers-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("button", { name: "Deselect all", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Review 0 flyers" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page
      .getByRole("button", { name: "Deselect all", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Continue to flyers" }),
    ).toBeDisabled();
  });

  test(`analysis overview, resume/cancel, progress, timeline, filters and downloads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let job = structuredClone(savedJob);
    const actions: string[] = [];
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: datasets }),
    );
    await page.route("https://example.test/logo.svg", (route) => route.abort());
    await page.route("**/api/enrichment/overview", (route) =>
      route.fulfill({ json: overview }),
    );
    await page.route("**/api/enrichment", (route) => {
      if (route.request().method() === "POST") {
        actions.push(route.request().postDataJSON().action);
        job = {
          ...job,
          status: "running",
          stage: "ocr",
          analysis: { ...job.analysis!, outcome: "ocr" },
        };
      }
      return route.fulfill({
        json:
          route.request().method() === "POST"
            ? job
            : { enabled: true, mode: "local", reason: "", job },
      });
    });
    await page.route("**/api/enrichment/cancel", (route) => {
      expect(route.request().postDataJSON()).toEqual({ job_id: job.id });
      job = {
        ...job,
        status: "cancelled",
        stage: "cancelled",
        analysis: { ...job.analysis!, outcome: "cancelled" },
      };
      return route.fulfill({ json: job });
    });
    for (const value of ["results", "evidence"])
      await page.route(`**/api/enrichment?download=${value}`, (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({ format: value }),
        }),
      );
    await page.goto("/data?tab=analysis");
    await expect(
      page.getByRole("tab", { name: "Offer Analysis" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".scope-metrics dd")).toHaveText([
      "10",
      "2",
      "3",
      "20",
    ]);
    await page
      .getByText("Supported categories & excluded offers", { exact: true })
      .click();
    await expect(page.locator(".exclusion-list")).toContainText("Expired · 4");
    await expect(page.locator(".exclusion-list")).toContainText("Upcoming · 2");
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "4");
    await expect(page.getByText("40% complete", { exact: true })).toBeVisible();
    await expect(
      page.locator(".analysis-progress-dashboard .analysis-metrics dd"),
    ).toHaveText(["1", "1", "1", "3", "2", "30 sec"]);
    const timeline = page.getByRole("log");
    await expect(timeline).toContainText(
      "Product details passed the evidence checks.",
    );
    await expect(timeline).toContainText("Apples 1 kg");
    await expect(timeline).not.toContainText("raw-technical-marker");
    await page.getByText("Detailed technical logs", { exact: true }).click();
    await expect(page.locator(".technical-activity")).toContainText(
      "raw-technical-marker",
    );
    await page
      .getByRole("button", { name: "Resume Analysis", exact: true })
      .click();
    expect(actions).toEqual(["resume"]);
    await expect(
      page.getByRole("button", { name: "Start Analysis", exact: true }),
    ).toBeDisabled();
    await page.getByRole("tab", { name: "Fetch Flyers" }).click();
    await expect(
      page.getByRole("button", { name: "Find stores & flyers" }),
    ).toBeDisabled();
    await page.getByRole("tab", { name: "Offer Analysis" }).click();
    await page
      .getByRole("button", { name: "Cancel analysis", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Resume Analysis", exact: true }),
    ).toBeEnabled();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "4");
    const results = page.locator(".analysis-results");
    await results
      .getByRole("combobox", { name: "Store", exact: true })
      .selectOption("Market");
    await results
      .getByRole("combobox", { name: "Category", exact: true })
      .selectOption("produce");
    await results
      .getByRole("combobox", { name: "Status", exact: true })
      .selectOption("failed");
    await expect(results.locator(".analysis-result-list li")).toHaveCount(1);
    await expect(results).toContainText("Pears");
    await results.getByRole("button", { name: "Clear filters" }).click();
    await expect(results.locator(".analysis-result-list li")).toHaveCount(4);
    for (const [label, filename] of [
      ["Download Results & Activity", "weekly-flyer-analysis.json"],
      ["Download Detailed Evidence", "weekly-flyer-evidence.json"],
    ]) {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: label, exact: true }).click();
      expect((await download).suggestedFilename()).toBe(filename);
    }
    await page.screenshot({
      path: `test-results/guided-analysis-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Resume Analysis", exact: true }),
    ).toBeEnabled();
  });
}

test("metadata failure and empty catalogs never fetch products", async ({
  page,
}) => {
  let fail = true;
  let downloads = 0;
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: datasets }),
  );
  await page.route("**/api/datasets/flyers/catalog?*", (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: { error: "No connection. Try again." } }
        : { json: { locations: ["K1A0B1"], flyers: [] } },
    ),
  );
  await page.route("**/api/datasets/flyers/refresh", (route) => {
    downloads++;
    return route.fulfill({ json: {} });
  });
  await page.goto("/data");
  await page.getByLabel("Postal code", { exact: true }).fill("K1A0B1");
  await page.getByRole("button", { name: "Find stores & flyers" }).click();
  await expect(page.locator(".flyer-refresh").getByRole("alert")).toContainText(
    "No connection",
  );
  fail = false;
  await page.getByRole("button", { name: "Find stores & flyers" }).click();
  await expect(page.getByText(/No grocery flyers are available/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue to flyers" }),
  ).toBeDisabled();
  expect(downloads).toBe(0);
});

test("real read-only overview works with fixture data and excludes diagnostic fields", async ({
  page,
}) => {
  const response = await page.request.get("/api/enrichment/overview");
  expect(response.status()).toBe(200);
  const value = await response.json();
  expect(value.stored).toBeGreaterThan(0);
  expect(
    value.eligible +
      Object.values(value.excluded).reduce<number>(
        (sum, n) => sum + Number(n),
        0,
      ),
  ).toBe(value.stored);
  expect(JSON.stringify(value)).not.toMatch(
    /snapshot|raw_json|runtime|fingerprint/,
  );
});

test("a queued fresh run does not display an earlier run as current progress", async ({
  page,
}) => {
  const old = structuredClone(overview);
  old.resultProgress = { ...savedJob.analysis!, completed: 10 };
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: datasets }),
  );
  await page.route("**/api/enrichment/overview", (route) =>
    route.fulfill({ json: old }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "local",
        reason: "",
        run: {
          week: currentFlyerWeek(),
          total: 10,
          completed: 10,
          status: "done",
        },
        job: {
          ...savedJob,
          status: "queued",
          stage: "queued",
          message: "Analysis queued.",
          analysis: undefined,
        },
      },
    }),
  );
  await page.goto("/data?tab=analysis");
  await expect(page.locator(".scope-metrics dd")).toHaveCount(4);
  await expect(
    page.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText("100% complete", { exact: true })).toHaveCount(0);
});
