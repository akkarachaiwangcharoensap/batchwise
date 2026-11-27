import { test, expect } from "./fixtures";
import type { DatasetStatus, Job } from "../../lib/types";

const averages = {
  finished_at: "2026-11-26T12:00:00Z",
  release_date: "2026-11-01",
  latest_month: "2026-10",
  rows_read: 10,
  generation_id: "monthly-fixture",
};
const savedFlyers: Job = {
  id: "11111111-1111-4111-8111-111111111111",
  dataset: "flyers",
  status: "done",
  stage: "done",
  message:
    "Flyer offers are saved, but Statistics Canada data could not be loaded.",
  started_at: "2026-11-26T12:00:00Z",
  flyer_result: {
    source_status: "ok",
    comparison_status: "not_run",
    statscan_status: "failed",
  },
};
const emptyStatus = (): DatasetStatus => ({
  registry: [],
  datasets: { generation: "no-monthly-source", statscan: null, matcher: null },
  flyers: { status: "ok", rows: 2, finished_at: "2026-11-26T12:00:00Z" },
  refresh: {
    enabled: true,
    mode: "local",
    flyers: true,
    flyersPostal: true,
    reason: "",
  },
  jobs: [structuredClone(savedFlyers)],
  lastCheck: null,
});

for (const width of [320, 390, 1280]) {
  test(`monthly averages can be retried from Fetch Flyers at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    let status = emptyStatus();
    const requests: unknown[] = [];
    await page.route("**/api/datasets", (route) =>
      route.fulfill({ json: status }),
    );
    await page.route("**/api/datasets/statscan/refresh", async (route) => {
      requests.push(route.request().postDataJSON());
      const job: Job = {
        id: "22222222-2222-4222-8222-222222222222",
        dataset: "statscan",
        status: "running",
        stage: "downloading",
        message: "Downloading monthly averages.",
        started_at: "2026-11-26T12:01:00Z",
      };
      status.jobs = [...status.jobs, job];
      await route.fulfill({ status: 202, json: job });
    });
    const browse = "/?q=Apples&postal=K1N7K8&province=ON";
    await page.goto("/data?from=" + encodeURIComponent(browse));
    const section = page.getByRole("region", {
      name: "Statistics Canada averages",
      exact: true,
    });
    await expect(section).toContainText(
      "Your saved flyer offers are still available",
    );
    await expect(page.locator(".update-badge")).toHaveText(
      "Flyers saved; averages unavailable",
    );
    expect(requests).toEqual([]);
    await section
      .getByRole("button", { name: "Load Statistics Canada data", exact: true })
      .click();
    await expect.poll(() => requests.length).toBe(1);
    expect(requests).toEqual([{ force: false }]);
    await expect(
      section.getByRole("button", {
        name: "Loading Statistics Canada data…",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Find stores & flyers", exact: true }),
    ).toBeDisabled();
    status = {
      ...status,
      datasets: {
        generation: "monthly-ready",
        statscan: averages,
        matcher: null,
      },
      jobs: status.jobs.map((job) =>
        job.dataset === "statscan"
          ? {
              ...job,
              status: "done",
              stage: "done",
              message: "Monthly averages loaded.",
            }
          : job,
      ),
    };
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(section).toContainText("October 2026");
    await expect(page.locator(".update-badge")).toHaveText(
      "Flyers saved; averages now available",
    );
    await expect(page.locator(".flyer-update-outcomes")).toContainText(
      "Loaded after this flyer fetch",
    );
    await expect(
      section.getByRole("button", {
        name: "Update Statistics Canada data",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(
      page.getByRole("link", { name: "Browse offers", exact: true }),
    ).toHaveAttribute("href", browse);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    await page.screenshot({
      path: `test-results/monthly-recovery-${width}.png`,
      fullPage: true,
    });
  });
}

test("automatic reference loading has a distinct phase and does not start a second UI download", async ({
  page,
}) => {
  const status = emptyStatus();
  status.jobs = [
    {
      ...savedFlyers,
      status: "running",
      stage: "statscan_downloading",
      message: "Downloading Statistics Canada data.",
      flyer_result: undefined,
    },
  ];
  let posts = 0;
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: status }),
  );
  await page.route("**/api/datasets/statscan/refresh", (route) => {
    posts++;
    return route.fulfill({
      status: 500,
      json: { error: "Unexpected duplicate request" },
    });
  });
  await page.goto("/data");
  await expect(page.locator(".flyer-update-phase")).toContainText(
    "Downloading Statistics Canada averages",
  );
  const section = page.getByRole("region", {
    name: "Statistics Canada averages",
    exact: true,
  });
  await expect(
    section.getByRole("button", { name: "Loading Statistics Canada data…" }),
  ).toBeDisabled();
  expect(posts).toBe(0);
  status.datasets = { generation: "ready", statscan: averages, matcher: null };
  status.jobs = [
    {
      ...savedFlyers,
      flyer_result: {
        source_status: "ok",
        statscan_status: "loaded",
        comparison_status: "checked",
      },
    },
  ];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".flyer-update-outcomes")).toContainText(
    "Loaded automatically",
  );
  await expect(
    section.getByRole("button", { name: "Update Statistics Canada data" }),
  ).toBeEnabled();
  expect(posts).toBe(0);
  status.jobs = [
    {
      ...savedFlyers,
      progress: {
        stage: "complete",
        message: "Some flyers saved",
        current_store: null,
        flyers_fetched: 1,
        items_written: 2,
        items_removed: 0,
        errors: 1,
        updated_at: "2026-11-26T12:01:00Z",
      },
    },
  ];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".update-badge")).toHaveText("Updated with errors");
  await expect(page.locator(".flyer-update-outcomes")).toContainText(
    "Loaded after this flyer fetch",
  );
  await expect(page.locator(".flyer-refresh-feedback")).toContainText(
    "Some flyer downloads failed",
  );
});

test("manual monthly loading supports token correction without persisting credentials", async ({
  page,
}) => {
  const status = emptyStatus();
  status.refresh.mode = "token";
  const credentials: string[] = [];
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: status }),
  );
  await page.route("**/api/datasets/statscan/refresh", async (route) => {
    const credential = route.request().headers().authorization;
    credentials.push(credential);
    if (credential !== "Bearer correct-fixture-token")
      return route.fulfill({
        status: 401,
        json: { error: "The refresh token is invalid." },
      });
    const job: Job = {
      id: "22222222-2222-4222-8222-222222222222",
      dataset: "statscan",
      status: "done",
      stage: "done",
      message: "Monthly averages loaded.",
      started_at: "2026-11-26T12:01:00Z",
    };
    status.datasets = {
      generation: "ready",
      statscan: averages,
      matcher: null,
    };
    status.jobs.push(job);
    return route.fulfill({ status: 202, json: job });
  });
  await page.goto("/data");
  const section = page.getByRole("region", {
    name: "Statistics Canada averages",
    exact: true,
  });
  await section
    .getByRole("button", { name: "Load Statistics Canada data" })
    .click();
  const token = section.getByLabel("Statistics Canada refresh token", {
    exact: true,
  });
  await expect(token).toBeFocused();
  expect(credentials).toEqual([]);
  await token.fill("wrong-fixture-token");
  await section
    .getByRole("button", { name: "Load Statistics Canada data" })
    .click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "The refresh token is invalid." }),
  ).toBeVisible();
  await token.fill("correct-fixture-token");
  await section
    .getByRole("button", { name: "Load Statistics Canada data" })
    .click();
  await expect(
    section.getByRole("button", { name: "Update Statistics Canada data" }),
  ).toBeEnabled();
  await expect(token).toHaveCount(0);
  expect(credentials).toEqual([
    "Bearer wrong-fixture-token",
    "Bearer correct-fixture-token",
  ]);
  const stored = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]),
  );
  expect(stored).not.toContain("fixture-token");
});

test("disabled operations leave the manual load button disabled", async ({
  page,
}) => {
  const status = emptyStatus();
  status.refresh = {
    ...status.refresh,
    enabled: false,
    reason: "Data updates are disabled on this server.",
  };
  await page.route("**/api/datasets", (route) =>
    route.fulfill({ json: status }),
  );
  await page.goto("/data");
  const section = page.getByRole("region", {
    name: "Statistics Canada averages",
    exact: true,
  });
  await expect(
    section.getByRole("button", { name: "Load Statistics Canada data" }),
  ).toBeDisabled();
  await expect(section).toContainText("Data updates are disabled");
});
