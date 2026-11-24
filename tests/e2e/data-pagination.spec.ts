import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

for (const width of [390, 1280]) {
  test(`long data histories stay paged and deletion clamps the last page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let ids = Array.from({ length: 10 }, (_, i) => 10 - i);
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const flyers = ids.map((id) => ({
        id,
        started_at: "2026-11-12T12:00:00Z",
        status: "ok",
        items_written: 1,
        remaining_items: 1,
        remaining_flyers: 1,
        dependent_comparisons: 15,
        error_count: 0,
      }));
      const statscan = ids.map((id) => ({
        id,
        finished_at: "2026-11-12T12:00:00Z",
        remaining_records: 1,
        rows_read: 1,
        first_month: "2026-10",
        last_month: "2026-10",
      }));
      const matcher = ids.map((id) => ({
        id,
        finished_at: "2026-11-12T12:00:00Z",
        remaining_items: 1,
        comparison_records: 15,
        archived_items: 0,
      }));
      body.overview.history = { flyers, statscan, matcher };
      body.overview.files.backups = Array.from({ length: 7 }, (_, id) => ({
        id: `file:${id}`,
        name: `Backup ${id}`,
        bytes: 1024,
        modified_at: "2026-11-12T12:00:00Z",
      }));
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      if (body.fingerprint) ids = ids.filter((id) => id !== body.target.id);
      await route.fulfill({
        json: {
          fingerprint: "a".repeat(64),
          entries: 1,
          items: 1,
          flyers: 1,
          dependencies: { items: 1, comparisons: 15, archived: 0, entries: 1 },
          removed: !!body.fingerprint,
          compacted: true,
        },
      });
    });
    await page.goto("/data?tab=storage");
    const section = page.getByRole("region", {
      name: "Flyer fetch groups",
      exact: true,
    });
    const pager = page.getByRole("navigation", {
      name: "Flyer groups pages",
      exact: true,
    });
    await expect(section.locator(".update-bars > li")).toHaveCount(3);
    await expect(pager).toContainText("1–3 of 10");
    await section
      .getByRole("checkbox", { name: "Select flyer update #10", exact: true })
      .check();
    await pager.getByRole("button", { name: "Next", exact: true }).click();
    await expect(pager).toContainText("4–6 of 10");
    await expect(
      section.getByRole("button", {
        name: "Delete 0 selected flyer updates",
        exact: true,
      }),
    ).toBeDisabled();
    await pager.getByRole("button", { name: "Next", exact: true }).click();
    await pager.getByRole("button", { name: "Next", exact: true }).click();
    await expect(section.locator(".update-bars > li")).toHaveCount(1);
    await section
      .getByRole("button", { name: "Delete flyer update #1", exact: true })
      .click();
    await section
      .getByRole("button", { name: "Delete entire group", exact: true })
      .click();
    await expect(pager).toContainText("7–9 of 9");
    await expect(section.locator(".update-bars > li")).toHaveCount(3);
    await expect(
      pager.getByRole("button", { name: "Next", exact: true }),
    ).toBeDisabled();
    const monthly = page.getByRole("region", {
      name: "Monthly-average import groups",
      exact: true,
    });
    await expect(monthly.locator(".comparison-updates > li")).toHaveCount(3);
    const backups = page.getByRole("region", {
      name: "Recovery backups",
      exact: true,
    });
    await backups.getByText("Browse files", { exact: true }).click();
    await expect(backups.locator(".data-file-list > li")).toHaveCount(3);
    await backups
      .getByRole("navigation")
      .getByRole("button", { name: "Next", exact: true })
      .click();
    await expect(backups).toContainText("4–6 of 7");
    await page
      .getByText("Calculated comparisons · advanced", { exact: true })
      .click();
    const comparisons = page.getByRole("region", {
      name: "Saved comparison updates",
      exact: true,
    });
    await expect(comparisons.locator(".comparison-updates > li")).toHaveCount(
      3,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: `test-results/paged-data-${width}.png`,
      fullPage: true,
    });
  });
}

test("retained history includes groups older than the legacy eight-entry summary", async ({
  request,
}) => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  try {
    for (let id = 8000; id < 8010; id++)
      db.prepare(
        "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(?,'2026-01-01','2026-01-01','ok')",
      ).run(id);
    const body = await (await request.get("/api/datasets")).json();
    expect(body.overview.flyerUpdates).toHaveLength(8);
    expect(
      body.overview.history.flyers.some(
        (row: { id: number }) => row.id === 8000,
      ),
    ).toBe(true);
  } finally {
    db.prepare("DELETE FROM fetch_runs WHERE id BETWEEN 8000 AND 8009").run();
    db.close();
  }
});
