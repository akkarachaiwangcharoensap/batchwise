import { test, expect } from "./fixtures";
import Database from "better-sqlite3";
import fs from "node:fs";

for (const width of [390, 1280]) {
  test(`each update has scoped deletion with confirmation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const deleted = new Set<string>();
    let removals = 0;
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.overview) delete body.overview.history;
      body.overview.flyerUpdates = deleted.has("flyers")
        ? []
        : [
            {
              id: 1,
              started_at: "2026-11-10T12:00:00Z",
              finished_at: "2026-11-10T12:01:00Z",
              status: "ok",
              items_written: 500,
              error_count: 0,
              remaining_items: 3,
              remaining_flyers: 1,
            },
          ];
      body.overview.comparisonUpdates = deleted.has("matcher")
        ? []
        : [
            {
              id: 10,
              finished_at: "2026-11-10T12:02:00Z",
              rows_read: 100,
              matched: 80,
              comparable: 50,
              remaining_items: 100,
              comparison_records: 1100,
              archived_items: 2,
              current: true,
            },
          ];
      body.overview.comparisonResults = [
        { status: "below_benchmark", records: 500 },
        { status: "not_comparable", records: 600 },
      ];
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      const flyer = body.target.dataset === "flyers";
      if (body.fingerprint) {
        removals++;
        deleted.add(body.target.dataset);
      }
      await route.fulfill({
        json: {
          dependencies: flyer
            ? { items: 3, comparisons: 33, archived: 1, entries: 1 }
            : undefined,
          target: body.target,
          fingerprint: "a".repeat(64),
          items: flyer ? 3 : 100,
          flyers: flyer ? 1 : 0,
          comparisons: flyer ? 0 : 1100,
          archived: flyer ? 0 : 2,
          historyOnly: false,
          removed: !!body.fingerprint,
          backupCreated: !!body.fingerprint,
        },
      });
    });
    await page.goto("/data?tab=storage");
    await expect(
      page.getByRole("heading", { name: "Browsing preferences" }),
    ).toHaveCount(0);
    await expect(
      page.getByText("Clean up flyer data", { exact: true }),
    ).toHaveCount(0);
    await page.getByRole("tab", { name: "Sources & tools" }).click();
    await page.getByText("About the data", { exact: true }).click();
    await expect(page.locator(".source-cards")).toContainText(
      "Matching links a flyer product",
    );
    await page.getByRole("tab", { name: "Stored data" }).click();
    await page.getByText("Comparison coverage", { exact: true }).click();
    await page
      .getByText("Calculated comparisons · advanced", { exact: true })
      .click();
    await page.getByText("Results by region", { exact: true }).click();
    await expect(page.locator(".comparison-breakdown")).toContainText(
      "Below average",
    );
    const flyerDelete = page.getByRole("button", {
      name: "Delete flyer update #1",
      exact: true,
    });
    await flyerDelete.click();
    await expect(page.locator(".removal-preview")).toContainText(
      "Remaining offers",
    );
    await expect(page.locator(".removal-preview dd").first()).toHaveText("3");
    await expect(page.locator(".data-cascade-preview")).toContainText(
      "Also deleted automatically",
    );
    await expect(page.locator(".data-cascade-preview")).toContainText("33");
    expect(removals).toBe(0);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(flyerDelete).toBeVisible();
    expect(removals).toBe(0);
    await flyerDelete.click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `test-results/settings-update-delete-${width}.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page
      .getByRole("button", { name: "Delete entire group", exact: true })
      .click();
    await expect(flyerDelete).toHaveCount(0);
    await expect(page.locator(".data-removal-feedback")).toContainText(
      "flyer update #1 deleted",
    );
    await page
      .getByRole("button", {
        name: "Delete comparison update #10",
        exact: true,
      })
      .click();
    await expect(page.locator(".removal-preview")).toContainText(
      "Regional comparison records",
    );
    await expect(page.locator(".removal-preview")).toContainText("1,100");
    await page
      .getByRole("button", { name: "Delete entire group", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Delete comparison update #10",
        exact: true,
      }),
    ).toHaveCount(0);
    expect(removals).toBe(2);
  });
}

for (const width of [390, 1280]) {
  test(`selected updates delete together with one confirmation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const deleted = new Set<string>();
    const applied: { dataset: string; id: number }[][] = [];
    await page.route("**/api/datasets", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.overview) delete body.overview.history;
      body.overview.flyerUpdates = [1, 2, 3]
        .filter((id) => !deleted.has(`flyers:${id}`))
        .map((id) => ({
          id,
          started_at: "2026-11-10T12:00:00Z",
          finished_at: "2026-11-10T12:01:00Z",
          status: "ok",
          items_written: 30,
          error_count: 0,
          remaining_items: 3,
          remaining_flyers: 1,
        }));
      body.overview.comparisonUpdates = [10, 11, 12]
        .filter((id) => !deleted.has(`matcher:${id}`))
        .map((id) => ({
          id,
          finished_at: "2026-11-10T12:00:00Z",
          rows_read: 30,
          matched: 20,
          comparable: 10,
          remaining_items: 30,
          comparison_records: 330,
          archived_items: 0,
          current: id === 12,
        }));
      await route.fulfill({ response, json: body });
    });
    await page.route("**/api/datasets/cleanup", async (route) => {
      const body = route.request().postDataJSON();
      const targets = body.targets ?? [body.target];
      if (body.fingerprint) {
        applied.push(targets);
        targets.forEach((target: { dataset: string; id: number }) =>
          deleted.add(`${target.dataset}:${target.id}`),
        );
      }
      await route.fulfill({
        json: {
          fingerprint: "b".repeat(64),
          entries: targets.length,
          items: 6,
          flyers: 1,
          comparisons: 660,
          archived: 0,
          historyOnly: false,
          removed: !!body.fingerprint,
        },
      });
    });
    await page.goto("/data?tab=storage");
    await page
      .getByText("Calculated comparisons · advanced", { exact: true })
      .click();
    for (const dataset of ["flyers", "matcher"] as const) {
      const flyer = dataset === "flyers";
      const noun = flyer ? "flyer" : "comparison";
      const ids = flyer ? [1, 2, 3] : [10, 11, 12];
      const section = page.getByRole("region", {
        name: flyer ? "Flyer fetch groups" : "Saved comparison updates",
        exact: true,
      });
      await section
        .getByRole("checkbox", {
          name: `Select all shown ${noun} updates`,
          exact: true,
        })
        .check();
      await section
        .getByRole("checkbox", {
          name: `Select ${noun} update #${ids[2]}`,
          exact: true,
        })
        .uncheck();
      const trigger = section.getByRole("button", {
        name: `Delete 2 selected ${noun} updates`,
        exact: true,
      });
      await trigger.click();
      const confirm = section.getByRole("button", {
        name: "Delete selected groups",
        exact: true,
      });
      await expect(confirm).toBeVisible();
      const before = applied.length;
      // Changing the selection invalidates its existing preview.
      await section
        .getByRole("checkbox", {
          name: `Select ${noun} update #${ids[2]}`,
          exact: true,
        })
        .check();
      await expect(confirm).toHaveCount(0);
      await section
        .getByRole("checkbox", {
          name: `Select ${noun} update #${ids[2]}`,
          exact: true,
        })
        .uncheck();
      await trigger.click();
      expect(applied.length).toBe(before);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/batch-delete-${noun}-${width}.png`,
        fullPage: true,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await confirm.click();
      await expect(
        section.getByRole("checkbox", {
          name: `Select ${noun} update #${ids[0]}`,
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        section.getByRole("checkbox", {
          name: `Select ${noun} update #${ids[2]}`,
          exact: true,
        }),
      ).not.toBeChecked();
      expect(applied.length).toBe(before + 1);
      expect([...applied.at(-1)!].sort((a, b) => a.id - b.id)).toEqual(
        ids.slice(0, 2).map((id) => ({ dataset, id })),
      );
    }
    await page.unrouteAll({ behavior: "wait" });
  });
}

test("sequential deletions exceed the old five-request limit and a batch uses one backup", async ({
  request,
}) => {
  const db = new Database("/tmp/flyer-web-e2e/flyers.db");
  const create = () =>
    Number(
      db
        .prepare(
          "INSERT INTO fetch_runs(started_at,finished_at,status) VALUES('2026-11-10','2026-11-10','ok')",
        )
        .run().lastInsertRowid,
    );
  const remove = async (ids: number[]) => {
    const selection =
      ids.length === 1
        ? { target: { dataset: "flyers", id: ids[0] } }
        : { targets: ids.map((id) => ({ dataset: "flyers", id })) };
    const preview = await request.post("/api/datasets/cleanup", {
      data: { ...selection, fingerprint: null },
    });
    expect(preview.status(), await preview.text()).toBe(200);
    const plan = await preview.json();
    const apply = await request.post("/api/datasets/cleanup", {
      data: { ...selection, fingerprint: plan.fingerprint },
    });
    expect(apply.status(), await apply.text()).toBe(200);
    return apply.json();
  };
  for (let index = 0; index < 7; index++) await remove([create()]);
  const ids = [create(), create(), create()];
  const backupCount = () =>
    fs
      .readdirSync("/tmp/flyer-web-e2e/state/cleanup-backups")
      .filter((name) => name.startsWith("flyers-")).length;
  const before = backupCount();
  const batch = await remove(ids.slice(0, 2));
  expect(batch.entries).toBe(2);
  expect(backupCount()).toBe(before + 1);
  expect(
    db.prepare("SELECT id FROM fetch_runs WHERE id=?").get(ids[2]),
  ).toBeDefined();
  const mixed = await request.post("/api/datasets/cleanup", {
    data: {
      targets: [
        { dataset: "flyers", id: ids[2] },
        { dataset: "matcher", id: 1 },
      ],
      fingerprint: null,
    },
  });
  expect(mixed.status()).toBe(400);
  const duplicate = await request.post("/api/datasets/cleanup", {
    data: {
      targets: [
        { dataset: "flyers", id: ids[2] },
        { dataset: "flyers", id: ids[2] },
      ],
      fingerprint: null,
    },
  });
  expect(duplicate.status()).toBe(400);
  await remove([ids[2]]);
  db.close();
});

test("targeted route removes comparison data and flyer-update data only in fixtures", async ({
  request,
}) => {
  const original = await (await request.get("/api/datasets")).json();
  const comparisonId = original.overview.comparisonUpdates[0].id;
  const flyerId = original.overview.flyerUpdates[0].id;
  const unauthorized = await request.post("/api/datasets/cleanup", {
    headers: { Origin: "https://another.example" },
    data: { target: { dataset: "flyers", id: flyerId }, fingerprint: null },
  });
  expect(unauthorized.status()).toBe(403);
  const invalid = await request.post("/api/datasets/cleanup", {
    data: { target: { dataset: "unknown", id: 1 }, fingerprint: null },
  });
  expect(invalid.status()).toBe(400);
  for (const [dataset, id] of [
    ["matcher", comparisonId],
    ["flyers", flyerId],
  ] as const) {
    const response = await request.post("/api/datasets/cleanup", {
      data: { target: { dataset, id }, fingerprint: null },
    });
    expect(response.status()).toBe(200);
    const preview = await response.json();
    const apply = await request.post("/api/datasets/cleanup", {
      data: { target: { dataset, id }, fingerprint: preview.fingerprint },
    });
    expect(apply.status()).toBe(200);
    const removal = await apply.json();
    expect(removal.backupCreated).toBe(true);
    expect(removal.compacted).toBe(true);
    expect(removal.reclaimedBytes).toBeGreaterThan(0);
    const after = await (await request.get("/api/datasets")).json();
    const storageId = dataset === "matcher" ? "benchmark" : "flyers";
    const bytes = (status: typeof original) =>
      status.overview.storage.find(
        (entry: { id: string }) => entry.id === storageId,
      ).bytes;
    expect(bytes(after)).toBeLessThan(bytes(original));
    if (dataset === "matcher") {
      expect(after.datasets.matcher).toBeNull();
      expect(
        after.overview.comparisonUpdates.some(
          (run: { id: number }) => run.id === id,
        ),
      ).toBe(false);
      expect(after.flyers.rows).toBe(original.flyers.rows);
    } else
      expect(
        after.overview.flyerUpdates.some(
          (run: { id: number }) => run.id === id,
        ),
      ).toBe(false);
    expect(after.datasets.statscan.generation_id).toBe(
      original.datasets.statscan.generation_id,
    );
  }
});
