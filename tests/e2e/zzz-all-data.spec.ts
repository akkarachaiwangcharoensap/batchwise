import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs";

test("all core data and app-owned artifacts can be cleared through protected previews", async ({
  request,
}) => {
  const root = "/tmp/flyer-web-e2e";
  await request.get("/api/user-data");
  expect(
    (
      await request.patch("/api/user-data", {
        data: {
          changes: [
            { key: "flyer:filters:v1", value: "category=produce", version: 0 },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  const personal = await (await request.get("/api/user-data")).json();
  const post = async (selection: object) => {
    const response = await request.post("/api/datasets/cleanup", {
      data: { ...selection, fingerprint: null },
    });
    expect(response.status(), await response.text()).toBe(200);
    const plan = await response.json();
    const apply = await request.post("/api/datasets/cleanup", {
      data: { ...selection, fingerprint: plan.fingerprint },
    });
    expect(apply.status(), await apply.text()).toBe(200);
    return apply.json();
  };
  const before = await (await request.get("/api/datasets")).json();
  expect(before.overview.monthlyRecords).toBeGreaterThan(0);
  await post({
    target: { dataset: "statscan", id: before.overview.monthlyUpdates[0].id },
  });
  let status = await (await request.get("/api/datasets")).json();
  expect(status.overview.monthlyRecords).toBe(0);
  expect(status.datasets.statscan).toBeNull();
  for (const clear of ["flyers", "matcher", "statscan"]) {
    const result = await post({ clear });
    expect(result.compacted).toBe(true);
  }
  for (const [file, tables] of [
    ["flyers.db", ["items", "flyers", "merchants", "locations", "fetch_runs"]],
    [
      "benchmark.db",
      ["matches", "comparisons", "archived_matches", "build_runs"],
    ],
    ["statscan.db", ["prices", "products", "geographies", "ingest_runs"]],
  ] as const) {
    const db = new Database(`${root}/${file}`, { readonly: true });
    for (const table of tables)
      expect(
        (
          db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
            n: number;
          }
        ).n,
      ).toBe(0);
    db.close();
  }
  fs.writeFileSync(`${root}/raw/${"a".repeat(64)}.zip`, "fixture archive");
  status = await (await request.get("/api/datasets")).json();
  expect(status.overview.files.backups.length).toBeGreaterThan(0);
  expect(status.overview.files.downloads.length).toBeGreaterThan(0);
  for (const kind of ["backups", "downloads"]) {
    const result = await post({ files: { kind, all: true } });
    expect(result.removedFiles).toBeGreaterThan(0);
  }
  status = await (await request.get("/api/datasets")).json();
  expect(status.overview.files).toEqual({ backups: [], downloads: [] });
  expect(status.overview.flyerItems).toBe(0);
  expect(status.overview.monthlyRecords).toBe(0);
  expect((await request.get("/api/items?limit=1")).status()).toBe(200);
  expect(await (await request.get("/api/user-data")).json()).toEqual(personal);
});
