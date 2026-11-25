import { test, expect } from "./fixtures";
import type { DatasetStatus, Job } from "../../lib/types";
import { currentFlyerWeek } from "../../lib/flyer-history";

const datasets: DatasetStatus = {
  registry: [],
  datasets: {
    generation: "preparation-fixture",
    statscan: null,
    matcher: null,
  },
  flyers: null,
  refresh: { enabled: true, flyers: true, mode: "local", reason: "" },
  jobs: [],
  lastCheck: null,
};
const updateJob: Job = {
  id: "11111111-1111-4111-8111-111111111111",
  dataset: "flyers",
  status: "running",
  stage: "fetching",
  message: "Fetching Fixture Market flyer.",
  started_at: new Date().toISOString(),
  progress: {
    stage: "fetching",
    message: "Fetching Fixture Market flyer.",
    current_store: "Fixture Market",
    flyers_fetched: 2,
    items_written: 240,
    items_removed: 17,
    errors: 1,
    updated_at: new Date().toISOString(),
  },
};

for (const width of [320, 390, 1280]) {
  test(`weekly preparation separates measured download outcomes and resumable analysis at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let source: Job | null = structuredClone(updateJob);
    let analysis: Job | null = null;
    const actions: string[] = [];
    const saved = {
      week: currentFlyerWeek(),
      status: "cancelled",
      total: 10,
      completed: 3,
      skipped_count: 0,
    };
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: { ...datasets, jobs: source ? [source] : [] } }),
    );
    await page.route("**/api/enrichment", (route) => {
      if (route.request().method() === "POST") {
        actions.push(route.request().postDataJSON().action);
        analysis = {
          id: "22222222-2222-4222-8222-222222222222",
          dataset: "enrichment",
          status: "running",
          stage: "ocr",
          message: "Reading stored offers.",
          started_at: new Date().toISOString(),
          analysis: {
            week: currentFlyerWeek(),
            total: 10,
            completed: 3,
            checked: 2,
            flagged: 1,
            errors: 0,
            cache_hits: 3,
            elapsed_seconds: 5,
            remaining_seconds: 10,
            outcome: "ocr",
          },
        };
        return route.fulfill({ status: 202, json: analysis });
      }
      return route.fulfill({
        json: {
          enabled: true,
          mode: "local",
          reason: "",
          job: analysis,
          run: saved,
        },
      });
    });
    const browse = "/?q=milk&postal=K1A0B1&province=ON";
    await page.goto("/data?from=" + encodeURIComponent(browse) + "#update");
    const workflow = page.getByRole("region", {
      name: "Fetch flyers",
      exact: true,
    });
    const download = workflow;
    const controls = page.locator(".analysis-actions");
    await expect(
      page.getByRole("tab", { name: "Offer Analysis" }),
    ).toBeVisible();
    await expect(download).toContainText("Current store: Fixture Market");
    const counts = download.locator(".flyer-update-counts > div");
    for (const [label, value] of [
      ["Flyers fetched", "2"],
      ["Offers saved", "240"],
      ["Listings removed", "17"],
      ["Download errors", "1"],
    ])
      await expect(counts.filter({ hasText: label }).locator("dd")).toHaveText(
        value,
      );
    await expect(download.getByRole("progressbar")).toHaveCount(0);
    await expect(
      controls.getByRole("button", {
        name: "Start Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeDisabled();
    await expect(
      controls.getByRole("button", {
        name: "Resume Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeDisabled();
    await download
      .getByRole("button", { name: "About flyer update counts" })
      .click();
    await expect(page.getByRole("tooltip")).toContainText(
      "inserts and updates",
    );
    await expect(page.getByRole("tooltip")).toContainText(
      "not a measure of storage freed",
    );
    await page.keyboard.press("Escape");

    source = { ...source!, stage: "matching", message: "Matching" };
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(download).toContainText(
      "Current step: Updating price comparisons",
    );
    await expect(download).not.toContainText("Current store:");
    source = {
      ...source,
      status: "failed",
      stage: "failed",
      message: "Flyers were saved, but price matching failed.",
      progress: { ...source.progress!, stage: "complete", current_store: null },
      flyer_result: { source_status: "partial", comparison_status: "failed" },
    };
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(download.locator(".update-badge")).toHaveText(
      "Flyers saved; comparisons need attention",
    );
    await expect(download.locator(".flyer-update-outcomes")).toContainText(
      "saved flyers are retained",
    );
    await expect(
      controls.getByRole("button", {
        name: "Resume Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeEnabled();
    const tools = new URL(
      (await download
        .getByRole("link", { name: "Review comparison tools" })
        .getAttribute("href"))!,
      page.url(),
    );
    expect(tools.searchParams.get("from")).toBe(browse);
    expect(tools.searchParams.get("tab")).toBe("sources");
    await page.getByRole("tab", { name: "Offer Analysis" }).click();
    await expect(
      controls.getByRole("button", {
        name: "Start Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeEnabled();
    await page.getByRole("tab", { name: "Fetch Flyers" }).click();
    await page.mouse.move(0, 0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: `test-results/preparation-outcomes-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });

    source = null;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const update = download.getByRole("button", {
      name: "Find stores & flyers",
      exact: true,
    });
    await expect(update).toBeEnabled();
    await page.getByRole("tab", { name: "Offer Analysis" }).click();
    await controls
      .getByRole("button", {
        name: "Resume Analysis",
        exact: true,
        includeHidden: true,
      })
      .click();
    await page.getByRole("tab", { name: "Fetch Flyers" }).click();
    expect(actions).toEqual(["resume"]);
    // The dataset poller still reports no jobs: analysis must block updates immediately.
    await expect(update).toBeDisabled();
    await expect(download).toContainText("Analysis is starting or running");
    await expect(
      controls.getByRole("button", {
        name: "Start Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeDisabled();
    analysis = {
      ...analysis!,
      status: "cancelled",
      analysis: { ...analysis!.analysis!, outcome: "cancelled" },
    };
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      controls.getByRole("button", {
        name: "Resume Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeEnabled();
    await expect(update).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.reload();
    await page.getByRole("tab", { name: "Offer Analysis" }).click();
    await expect(
      controls.getByRole("button", {
        name: "Resume Analysis",
        exact: true,
        includeHidden: true,
      }),
    ).toBeEnabled();
  });
}

test("unrecorded download counts stay unavailable and genuine zero counts remain visible", async ({
  page,
}) => {
  let source: Job = {
    ...updateJob,
    status: "queued",
    stage: "queued",
    progress: undefined,
  };
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: { ...datasets, jobs: [source] } }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        mode: "local",
        reason: "Analysis is not configured.",
        job: null,
      },
    }),
  );
  await page.goto("/data");
  const download = page.getByRole("region", {
    name: "Fetch flyers",
    exact: true,
  });
  await expect(download).toContainText("Waiting for download counts");
  await expect(download.locator(".flyer-update-counts")).toHaveCount(0);
  await expect(download.locator(".flyer-update-outcomes")).toHaveCount(0);
  source = {
    ...updateJob,
    progress: {
      ...updateJob.progress!,
      flyers_fetched: 0,
      items_written: 0,
      items_removed: 0,
      errors: 0,
    },
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(download.locator(".flyer-update-counts dd")).toHaveText([
    "0",
    "0",
    "0",
    "0",
  ]);
});

test("update activity follows new events only while the reader is at the latest entry", async ({
  page,
}) => {
  let source: Job = {
    ...updateJob,
    events: Array.from({ length: 30 }, (_, index) => ({
      at: new Date(Date.UTC(2026, 10, 24, 12, 0, index)).toISOString(),
      stage: "saved",
      message: `Recorded update ${index}: saved flyer offers for Fixture Market.`,
    })),
  };
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: { ...datasets, jobs: [source] } }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        mode: "local",
        reason: "Analysis is not configured.",
        job: null,
      },
    }),
  );
  await page.goto("/data");
  await page.getByText("View update activity", { exact: true }).click();
  const log = page.getByRole("log", { name: "Flyer update activity" });
  const atLatest = () =>
    log.evaluate(
      (node) => node.scrollHeight - node.clientHeight - node.scrollTop < 2,
    );
  await expect.poll(atLatest).toBe(true);
  await log.evaluate((node) => {
    node.scrollTop = 0;
    node.dispatchEvent(new Event("scroll"));
  });
  const latest = page.getByRole("button", {
    name: "Jump to latest",
    exact: true,
  });
  await expect(latest).toBeVisible();
  source = {
    ...source,
    events: [
      ...source.events!.slice(1),
      {
        at: "2026-11-24T12:00:31Z",
        stage: "saved",
        message: "A new flyer update arrived.",
      },
    ],
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(log).toContainText("A new flyer update arrived.");
  expect(await log.evaluate((node) => node.scrollTop)).toBe(0);
  await latest.click();
  await expect.poll(atLatest).toBe(true);
});

test("an unfinished current job takes precedence over an older completed saved report", async ({
  page,
}) => {
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: datasets }),
  );
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "local",
        reason: "",
        job: {
          id: "failed-current",
          dataset: "enrichment",
          status: "failed",
          stage: "failed",
          message: "Saved work retained.",
          started_at: new Date().toISOString(),
          analysis: {
            week: currentFlyerWeek(),
            total: 10,
            completed: 2,
            checked: 2,
            flagged: 0,
            errors: 0,
            cache_hits: 0,
            elapsed_seconds: 5,
            remaining_seconds: null,
            outcome: "failed",
          },
        },
        run: {
          week: currentFlyerWeek(),
          status: "done",
          total: 10,
          completed: 10,
          skipped_count: 0,
        },
      },
    }),
  );
  await page.goto("/data?tab=analysis");
  await expect(
    page.getByRole("button", {
      name: "Resume Analysis",
      exact: true,
      includeHidden: true,
    }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: "Start Analysis",
      exact: true,
      includeHidden: true,
    }),
  ).toBeEnabled();
});
