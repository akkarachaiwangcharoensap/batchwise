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
  test(`completed analysis offers only Restart (${reportOnly ? "saved report" : "job"})`, async ({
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
    await page.goto("/data");
    const controls = page
      .getByRole("region", { name: "Analyze weekly flyer offers" })
      .locator(".analysis-actions");
    await expect(
      controls.getByRole("button", { name: "Restart analysis", exact: true }),
    ).toBeEnabled();
    await expect(controls.getByRole("button")).toHaveCount(1);
    await page.reload();
    await expect(
      controls.getByRole("button", { name: "Restart analysis", exact: true }),
    ).toBeEnabled();
    await expect(controls.getByRole("button")).toHaveCount(1);
  });
}

test("a previous week's incomplete analysis does not show Resume or Restart", async ({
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
  await page.goto("/data");
  const controls = page.locator(".analysis-actions");
  await expect(
    controls.getByRole("button", { name: "Start analysis", exact: true }),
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
      expect(JSON.parse(route.request().postData()!)).toEqual({
        action: starts === 1 ? "start" : "resume",
      });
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
  await page.goto("/data");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(panel).toContainText(
    "Optional: verify product details and check references in stored offers.",
  );
  await panel
    .getByRole("button", { name: "Start analysis", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Analysis running…" }),
  ).toBeDisabled();
  await expect(
    panel.getByText("12 / 121 processed", { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole("log")).toContainText(
    "Reading English/French OCR",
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
    panel.getByRole("button", { name: "Resume analysis" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Download results & log" }),
  ).not.toBeVisible();
  await panel.getByText("Results & downloads", { exact: true }).click();
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download results & log" }).click();
  expect((await download).suggestedFilename()).toBe(
    "weekly-flyer-analysis.json",
  );
  await page.reload();
  await expect(
    panel.getByRole("button", { name: "Resume analysis" }),
  ).toBeEnabled();
  await panel.getByRole("button", { name: "Resume analysis" }).click();
  await expect(
    panel.getByRole("button", { name: "Analysis running…" }),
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
  await page.goto("/data");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Start analysis", exact: true }),
  ).toBeDisabled();
  await expect(panel).toContainText("enrichment:setup");
  available = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await panel
    .getByRole("button", { name: "Start analysis", exact: true })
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
  await page.goto("/data");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("link", { name: "Fresh gala apples 1 kg", exact: false }),
  ).toBeVisible();
  await expect(panel).toContainText("Fixture Grocery");
  await expect(
    panel.getByRole("button", { name: "About weekly analysis", exact: true }),
  ).toBeVisible();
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
    panel.getByRole("button", { name: "Resume analysis" }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toHaveCount(0);
  await expect(panel).toContainText("12 / 121 processed");
  await panel
    .getByRole("button", { name: "About weekly analysis", exact: true })
    .click();
  await expect(page.getByRole("note")).toContainText(
    "Cancel keeps completed work",
  );
  await expect(page.getByRole("note")).not.toContainText("15 minutes");
  await expect(page.getByRole("note")).toContainText("Runs locally on CPU");
  await expect(page.getByRole("note")).toContainText(
    "retries unfinished or failed offers",
  );
  await expect(page.getByRole("note")).toContainText(
    "Meat and poultry, Seafood, Dairy and eggs, Canned and jarred",
  );
  await expect(page.getByRole("note")).toContainText(
    "Weekly runs preserve manual edits and references.",
  );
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
  await page.goto("/data");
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
    panel.getByRole("button", { name: "Start analysis", exact: true }),
  ).toHaveCount(0);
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
  await page.goto("/data");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Start analysis", exact: true }),
  ).toHaveCount(0);
  const resume = panel.getByRole("button", {
    name: "Resume analysis",
    exact: true,
  });
  const restart = panel.getByRole("button", {
    name: "Restart analysis",
    exact: true,
  });
  await expect(resume).toBeEnabled();
  await expect(restart).toBeEnabled();
  await expect
    .poll(async () => {
      const resumeColor = await resume.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      const restartColor = await restart.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      );
      return resumeColor !== restartColor;
    })
    .toBe(true);
  const resumeColor = await resume.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  await page.screenshot({
    path: "test-results/analysis-controls-paused-390.png",
    fullPage: true,
  });
  await restart.focus();
  await restart.press("Enter");
  await expect.poll(() => actions).toEqual(["restart"]);
  await expect(
    panel.getByText("0 / 121 processed", { exact: false }),
  ).toBeVisible();
  await expect(restart).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Analysis running…" }),
  ).toBeDisabled();
  await expect(panel).toContainText(
    "Wait for the running analysis to stop before starting over",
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
  await page.goto("/data");
  const panel = page.getByRole("region", {
    name: "Analyze weekly flyer offers",
  });
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toBeEnabled();
  await expect(panel.getByRole("log")).toContainText("KIWIS | KIWIS · Metro");
  await expect(panel.getByRole("log")).toContainText(
    "continuing with remaining offers",
  );
  await expect(
    panel.getByRole("link", { name: "Peaches", exact: false }),
  ).toBeVisible();
  await expect(panel).toContainText("4 failed");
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
    panel.getByRole("button", { name: "Resume analysis", exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "Cancel analysis", exact: true }),
  ).toHaveCount(0);
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "9");
  await expect(panel).toContainText("finished with 4 failed offers");
});
