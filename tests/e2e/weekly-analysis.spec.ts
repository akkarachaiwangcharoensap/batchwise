import { test, expect } from "./fixtures";
import type { Job } from "../../lib/types";
import { currentFlyerWeek } from "../../lib/flyer-history";

const base: Job = {
  id: "12345678-1234-1234-1234-123456789abc",
  dataset: "enrichment",
  status: "running",
  stage: "ocr",
  message:
    "Reading English/French OCR for Fresh gala apples 1 kg · Fixture Grocery.",
  started_at: new Date().toISOString(),
  analysis: {
    week: currentFlyerWeek(),
    total: 121,
    completed: 12,
    checked: 6,
    flagged: 4,
    errors: 2,
    cache_hits: 0,
    elapsed_seconds: 30,
    remaining_seconds: 272,
    outcome: "ocr",
    current_item: {
      item_id: 11,
      name: "Fresh gala apples 1 kg",
      merchant: "Fixture Grocery",
      source_url: "https://flipp.com/en-ca/item/123-apples?postal_code=K1N7K8",
    },
  },
  events: [
    {
      at: new Date().toISOString(),
      stage: "ocr",
      message:
        "Reading English/French OCR for Fresh gala apples 1 kg · Fixture Grocery.",
    },
  ],
};

for (const reportOnly of [false, true]) {
  test(`completed analysis offers only Start Analysis (${reportOnly ? "saved report" : "job"})`, async ({
    page,
  }) => {
    const job: Job = {
      ...base,
      status: "done",
      stage: "done",
      analysis: {
        ...base.analysis!,
        completed: 121,
        errors: 0,
        outcome: "done",
        current_item: null,
      },
    };
    await page.route("**/api/enrichment", (route) =>
      route.fulfill({
        json: {
          enabled: true,
          mode: "local",
          reason: "",
          job: reportOnly ? null : job,
          run: reportOnly
            ? {
                week: currentFlyerWeek(),
                status: "done",
                total: 121,
                completed: 121,
                skipped_count: 0,
              }
            : null,
        },
      }),
    );
    await page.goto("/data?tab=analysis");
    const controls = page
      .getByRole("region", { name: "Analyze weekly flyer offers" })
      .locator(".analysis-actions");
    await expect(
      controls.getByRole("button", { name: "Start Analysis", exact: true }),
    ).toBeEnabled();
    await expect(controls.getByRole("button")).toHaveCount(1);
    await page.reload();
    await expect(
      controls.getByRole("button", { name: "Start Analysis", exact: true }),
    ).toBeEnabled();
    await expect(controls.getByRole("button")).toHaveCount(1);
  });
}

test("a previous week's incomplete analysis does not show Resume", async ({
  page,
}) => {
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "local",
        reason: "",
        job: {
          ...base,
          status: "cancelled",
          analysis: {
            ...base.analysis!,
            week: "2020-01-02",
            outcome: "cancelled",
          },
        },
      },
    }),
  );
  await page.goto("/data?tab=analysis");
  const controls = page.locator(".analysis-actions");
  await expect(
    controls.getByRole("button", { name: "Start Analysis", exact: true }),
  ).toBeEnabled();
  await expect(controls.getByRole("button")).toHaveCount(1);
});

test("weekly action shows live counts, logs, pause/resume and downloads", async ({
  page,
}) => {
  let job: Job | null = null;
  let starts = 0;
  await page.route("**/api/enrichment", async (route) => {
    if (route.request().method() === "POST") {
      starts++;
      expect(JSON.parse(route.request().postData()!).action).toBe(
        starts === 1 ? "start" : "resume",
      );
      job = base;
      return route.fulfill({ status: 202, json: job });
    }
    return route.fulfill({
      json: { enabled: true, mode: "local", reason: "", job },
    });
  });
  await page.route("**/api/enrichment?download=results", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ total: 121, automatic_population_allowed: false }),
    }),
  );
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(panel).toContainText(
    "Uses offers already downloaded. No need to fetch flyers again.",
  );
  await panel
    .getByRole("button", { name: "Start Analysis", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Start Analysis" }),
  ).toBeDisabled();
  await expect(
    panel.getByText("12 of 121 offers processed", { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole("log")).toContainText(
    "Reading the offer’s text and prices.",
  );
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "12");
  job = {
    ...base,
    status: "done",
    message: "Session paused; click Resume to process the remaining offers.",
    analysis: { ...base.analysis!, outcome: "paused" },
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    panel.getByRole("button", { name: "Resume Analysis" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Download Results & Activity" }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "Download Results & Activity" })
    .click();
  expect((await download).suggestedFilename()).toBe(
    "weekly-flyer-analysis.json",
  );
  await page.reload();
  await expect(
    panel.getByRole("button", { name: "Resume Analysis" }),
  ).toBeEnabled();
  await panel.getByRole("button", { name: "Resume Analysis" }).click();
  await expect(
    panel.getByRole("button", { name: "Start Analysis" }),
  ).toBeDisabled();
  expect(starts).toBe(2);
});

test("weekly analysis availability and token errors are actionable without storing credentials", async ({
  page,
}) => {
  let available = false;
  let attempts = 0;
  await page.route("**/api/enrichment", (route) => {
    if (route.request().method() === "POST") {
      attempts++;
      expect(route.request().headers().authorization).toBe(
        "Bearer temporary-token",
      );
      return route.fulfill({
        status: 401,
        json: { error: "Analysis token was rejected." },
      });
    }
    return route.fulfill({
      json: {
        enabled: available,
        mode: "token",
        reason: available ? "" : "Run npm run enrichment:setup first.",
        job: null,
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Start Analysis", exact: true }),
  ).toBeDisabled();
  await expect(panel).toContainText("enrichment:setup");
  available = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await panel
    .getByRole("button", { name: "Start Analysis", exact: true })
    .click();
  const token = panel.getByLabel("Analysis token");
  await expect(token).toBeFocused();
  expect(attempts).toBe(0);
  await token.fill("temporary-token");
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "Analysis token was rejected.",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel.getByRole("alert")).toContainText(
    "Analysis token was rejected.",
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain("temporary-token");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("cancel keeps the named offer visible, confirms stopping and offers resume after reload", async ({
  page,
}) => {
  let job: Job = base;
  let cancels = 0;
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({ json: { enabled: true, mode: "local", reason: "", job } }),
  );
  await page.route("**/api/enrichment/cancel", (route) => {
    expect(JSON.parse(route.request().postData()!)).toEqual({
      job_id: base.id,
    });
    cancels++;
    job = { ...job, cancel_requested: true };
    return route.fulfill({ status: 202, json: job });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("link", { name: "Fresh gala apples 1 kg", exact: false }),
  ).toBeVisible();
  await expect(panel).toContainText("Fixture Grocery");
  await expect(panel.locator(".workflow-note").first()).toBeVisible();
  await page.screenshot({
    path: "test-results/weekly-analysis-waiting-390.png",
    fullPage: true,
  });
  await panel
    .getByRole("button", { name: "Cancel analysis", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Cancelling…" }),
  ).toBeDisabled();
  await expect(panel).toContainText("Stopping the current operation");
  await page.reload();
  await expect(
    panel.getByRole("button", { name: "Cancelling…" }),
  ).toBeDisabled();
  job = {
    ...job,
    status: "cancelled",
    cancel_requested: false,
    message: "Analysis cancelled. Completed results are saved.",
    analysis: { ...job.analysis!, outcome: "cancelled", current_item: null },
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    panel.getByRole("button", { name: "Resume Analysis" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toHaveCount(0);
  await expect(panel).toContainText("12 of 121 offers processed");
  await expect(panel).toContainText("Resume Analysis keeps completed work");
  await panel
    .getByText("Supported categories & excluded offers", { exact: true })
    .click();
  await expect(
    panel.getByLabel("Categories included in weekly analysis"),
  ).toContainText("Meat and poultry");
  expect(cancels).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("a failed cancellation request leaves the process running and allows retry", async ({
  page,
}) => {
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: { enabled: true, mode: "local", reason: "", job: base },
    }),
  );
  await page.route("**/api/enrichment/cancel", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error:
          "Cancellation could not be confirmed. The analysis may still be running.",
      },
    }),
  );
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await panel
    .getByRole("button", { name: "Cancel analysis", exact: true })
    .click();
  await expect(panel.getByRole("alert")).toContainText("may still be running");
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Start Analysis", exact: true }),
  ).toBeDisabled();
});

test("incomplete analysis offers Resume and one fresh-run action", async ({
  page,
}) => {
  let job: Job = {
    ...base,
    status: "cancelled",
    analysis: { ...base.analysis!, outcome: "cancelled" },
  };
  const actions: string[] = [];
  await page.route("**/api/enrichment", (route) => {
    if (route.request().method() === "POST") {
      const { action } = JSON.parse(route.request().postData()!);
      actions.push(action);
      job = {
        ...base,
        id: "22345678-1234-1234-1234-123456789abc",
        analysis: {
          ...base.analysis!,
          completed: 0,
          checked: 0,
          flagged: 0,
          errors: 0,
          cache_hits: 0,
          elapsed_seconds: 0,
          remaining_seconds: null,
        },
      };
      return route.fulfill({ status: 202, json: job });
    }
    return route.fulfill({
      json: { enabled: true, mode: "local", reason: "", job },
    });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Start Analysis", exact: true }),
  ).toBeEnabled();
  const resume = panel.getByRole("button", {
    name: "Resume Analysis",
    exact: true,
  });
  const fresh = panel.getByRole("button", {
    name: "Start Analysis",
    exact: true,
  });
  await expect(resume).toBeEnabled();
  await expect(fresh).toBeEnabled();
  await expect
    .poll(async () => {
      const resumeColor = await resume.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      const freshColor = await fresh.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      return resumeColor !== freshColor;
    })
    .toBe(true);
  const resumeColor = await resume.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  await page.screenshot({
    path: "test-results/analysis-controls-paused-390.png",
    fullPage: true,
  });
  await fresh.focus();
  await fresh.press("Enter");
  await expect.poll(() => actions).toEqual(["start"]);
  await expect(
    panel.getByText("0 of 121 offers processed", { exact: false }),
  ).toBeVisible();
  await expect(resume).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Start Analysis" }),
  ).toBeDisabled();
  await expect(panel).toContainText(
    "wait for it to stop before starting or resuming",
  );
  const cancel = panel.getByRole("button", {
    name: "Cancel analysis",
    exact: true,
  });
  await expect(cancel).toBeEnabled();
  expect(
    await cancel.evaluate((node) => getComputedStyle(node).backgroundColor),
  ).not.toBe(resumeColor);
  await page.screenshot({
    path: "test-results/analysis-controls-390.png",
    fullPage: true,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("offer failures keep progress running and a partial finish offers Resume", async ({
  page,
}) => {
  let job: Job = {
    ...base,
    stage: "ocr",
    message: "Reading offer text: Peaches · Fixture Grocery.",
    analysis: {
      ...base.analysis!,
      total: 9,
      completed: 4,
      errors: 4,
      flagged: 0,
      checked: 0,
      current_item: {
        item_id: 33,
        name: "Peaches",
        merchant: "Fixture Grocery",
      },
    },
    events: [
      {
        at: new Date().toISOString(),
        stage: "validation",
        message:
          "KIWIS | KIWIS · Metro: extraction failed; continuing with remaining offers.",
      },
    ],
  };
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: { enabled: true, mode: "local", reason: "", job },
    }),
  );
  await page.goto("/data?tab=analysis");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toBeEnabled();
  await expect(panel.getByRole("log")).toContainText(
    "Couldn’t finish this step. Saved work is kept.",
  );
  await panel.getByText("Detailed technical logs", { exact: true }).click();
  await expect(panel.locator(".technical-activity")).toContainText(
    "KIWIS | KIWIS · Metro",
  );
  await expect(
    panel.getByRole("link", { name: "Peaches", exact: false }),
  ).toBeVisible();
  await expect(
    panel.locator('.analysis-metrics [data-status="failed"] dd'),
  ).toHaveText("4");
  await expect(panel).not.toContainText("Weekly analysis stopped");
  job = {
    ...job,
    status: "done",
    stage: "done",
    message:
      "Weekly analysis finished with 4 failed offers. Completed proposals are saved; Resume retries failed offers.",
    analysis: {
      ...job.analysis!,
      completed: 9,
      checked: 5,
      current_item: null,
      outcome: "partial",
    },
  };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    panel.getByRole("button", { name: "Resume Analysis", exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toHaveCount(0);
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "9");
  await expect(panel).toContainText("finished with 4 failed offers");
});

test("an interrupted retry still offers Resume when retained processed counts equal the total", async ({
  page,
}) => {
  await page.route("**/api/enrichment", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        mode: "local",
        reason: "",
        job: {
          ...base,
          status: "failed",
          stage: "failed",
          analysis: {
            ...base.analysis!,
            completed: 121,
            errors: 1,
            outcome: "llm",
          },
        },
        run: {
          week: currentFlyerWeek(),
          status: "running",
          total: 121,
          completed: 121,
          skipped_count: 0,
        },
      },
    }),
  );
  await page.goto("/data?tab=analysis");
  await expect(
    page.getByRole("button", { name: "Resume Analysis", exact: true }),
  ).toBeEnabled();
});
