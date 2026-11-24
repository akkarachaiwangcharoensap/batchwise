import { test, expect } from "./fixtures";

for (const width of [390, 1280]) {
  test(`monthly averages and stored files are managed from one page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const imports = new Set([20, 21]);
    let filesPresent = true;
    let applied = 0;
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.overview) delete body.overview.history;
      body.overview.monthlyRecords = imports.size * 12;
      body.overview.monthlyUpdates = [...imports].map((id) => ({
        id,
        finished_at: "2026-11-10T12:00:00Z",
        rows_read: 24,
        latest_month: "2026-10",
        remaining_records: 12,
        first_month: "2026-01",
        last_month: "2026-10",
      }));
      body.overview.files = {
        backups: filesPresent
          ? [
              {
                id: "file:backup.db",
                name: "Recovery copy",
                bytes: 1048576,
                modified_at: "2026-11-10T12:00:00Z",
              },
            ]
          : [],
        downloads: [],
      };
      if (!imports.size) body.datasets.statscan = null;
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      if (body.fingerprint) {
        applied++;
        if (body.clear) imports.clear();
        else if (body.files) filesPresent = false;
        else
          for (const target of body.targets ?? [body.target])
            imports.delete(target.id);
      }
      await route.fulfill({
        json: body.files
          ? {
              fingerprint: "f".repeat(64),
              files: 1,
              bytes: 1048576,
              removedFiles: 1,
              reclaimedBytes: 1048576,
            }
          : {
              fingerprint: "e".repeat(64),
              records: 12,
              entries: body.clear ? imports.size : 1,
              products: 2,
              geographies: 2,
              removed: !!body.fingerprint,
              backupCreated: true,
              compacted: true,
              historyOnly: false,
            },
      });
    });
    await page.goto("/settings?from=%2F%3Fsort%3Dprice");
    await page
      .getByRole("link", {
        name: "Update flyers for this location",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/data\?from=/);
    await expect(
      page.getByRole("heading", { name: "Flyers & analysis", exact: true }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Stored data" }).click();
    const monthly = page.getByRole("region", {
      name: "Monthly-average import groups",
      exact: true,
    });
    await monthly
      .getByRole("checkbox", {
        name: "Select monthly-average import #21",
        exact: true,
      })
      .check();
    await monthly
      .getByRole("button", {
        name: "Delete 1 selected monthly-average import",
        exact: true,
      })
      .click();
    await expect(monthly.locator(".removal-preview")).toContainText(
      "Monthly observations",
    );
    expect(applied).toBe(0);
    await monthly
      .getByRole("button", { name: "Delete entire group", exact: true })
      .click();
    await expect(
      monthly.getByRole("checkbox", {
        name: "Select monthly-average import #21",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      monthly.getByRole("checkbox", {
        name: "Select monthly-average import #20",
        exact: true,
      }),
    ).toBeVisible();
    await monthly
      .getByRole("button", {
        name: "Delete all monthly-average data",
        exact: true,
      })
      .click();
    await expect(monthly.locator(".removal-preview")).toContainText(
      "including entries outside the recent list",
    );
    await monthly
      .getByRole("button", {
        name: "Clear all data in this dataset",
        exact: true,
      })
      .click();
    await expect(
      page.locator(".data-stat").nth(1).locator("strong"),
    ).toHaveText("0");
    const backups = page.getByRole("region", {
      name: "Recovery backups",
      exact: true,
    });
    await backups
      .getByRole("button", { name: "Delete all backups", exact: true })
      .click();
    await expect(backups.locator(".removal-preview")).toContainText(
      "There is no backup of this deletion",
    );
    await backups.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(filesPresent).toBe(true);
    await backups
      .getByRole("button", { name: "Delete all backups", exact: true })
      .click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/manage-all-data-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await backups
      .getByRole("button", { name: "Permanently delete files", exact: true })
      .click();
    await expect(backups).toContainText("0 files");
    expect(applied).toBe(3);
    await page.unrouteAll({ behavior: "wait" });
  });
}
