import { test, expect } from "./fixtures";

const planKey = "flyer:shopping-plan:v1";
async function saved(page: import("@playwright/test").Page) {
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /Deal watchlist/ }),
  ).toBeVisible();
}

test("database watchlist survives cleared browser storage and a new browser context with the profile cookie", async ({
  page,
  browser,
}) => {
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await saved(page);
  const state = await page.context().storageState();
  expect(
    state.cookies.find((cookie) => cookie.name === "flyer_profile")?.httpOnly,
  ).toBe(true);
  const snapshot = await (await page.request.get("/api/user-data")).json();
  expect(
    JSON.parse(
      snapshot.records.find((r: { key: string }) => r.key === planKey).value,
    ).lists[0].entries,
  ).toHaveLength(1);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(1);
  const recovered = await browser.newContext({
    storageState: { cookies: state.cookies, origins: [] },
  });
  const again = await recovered.newPage();
  await again.goto("/plan");
  await expect(again.locator(".watch-row")).toHaveCount(1);
  await recovered.close();
  const isolated = await browser.newContext();
  const other = await isolated.newPage();
  await other.goto("/plan");
  await expect(
    other.getByRole("heading", { name: "Deal watchlist", exact: true }),
  ).toBeVisible();
  await expect(other.locator(".watch-row")).toHaveCount(0);
  await isolated.close();
});

test("legacy preferences and lists import once; URL values win and old browser values do not resurrect", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("flyer:filters:v1", "category=produce&province=ON");
    localStorage.setItem(
      "flyer:shopping-plan:v1",
      JSON.stringify({
        version: 1,
        activeList: "weekly",
        lists: [
          {
            id: "weekly",
            name: "Legacy groceries",
            shoppingDay: "",
            entries: [],
          },
        ],
        watches: [],
      }),
    );
  });
  await page.goto("/");
  await expect(page).toHaveURL(/category=produce/);
  await saved(page);
  let snapshot = await (await page.request.get("/api/user-data")).json();
  expect(snapshot.migrated).toBe(true);
  const plan = snapshot.records.find((r: { key: string }) => r.key === planKey);
  const updated = JSON.parse(plan.value);
  updated.lists[0].name = "Database groceries";
  expect(
    (
      await page.request.patch("/api/user-data", {
        data: {
          changes: [
            {
              key: planKey,
              value: JSON.stringify(updated),
              version: plan.version,
            },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  await page.goto("/plan");
  await expect(page.locator(".watch-group-heading h2")).toHaveText(
    "Database groceries",
  );
  await page.goto("/?category=meat");
  await expect(page).toHaveURL(/category=meat/);
  await saved(page);
  await expect
    .poll(async () => {
      snapshot = await (await page.request.get("/api/user-data")).json();
      return snapshot.records.find(
        (r: { key: string }) => r.key === "flyer:filters:v1",
      )?.value;
    })
    .toContain("category=meat");
  expect(
    await page.evaluate(() => localStorage.getItem("flyer:filters:v1")),
  ).toContain("category=produce");
});

test("personal persistence works when browser localStorage is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("Disabled");
      },
    });
  });
  await page.goto("/item/2");
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await saved(page);
  await page.reload();
  await expect(
    page.getByRole("button", {
      name: "Remove Apples 1 kg from watchlist",
      exact: true,
    }),
  ).toBeVisible();
});

test("failed saves remain visible and retry persists the pending list", async ({
  page,
}) => {
  await page.goto("/item/2");
  await saved(page);
  await page.route("**/api/user-data", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await expect(page.locator(".user-data-status")).toContainText(
    "have not been saved",
  );
  expect(
    (await (await page.request.get("/api/user-data")).json()).records.find(
      (r: { key: string }) => r.key === planKey,
    ),
  ).toBeUndefined();
  await page.unroute("**/api/user-data");
  await page
    .locator(".user-data-status")
    .getByRole("button", { name: "Retry", exact: true })
    .click();
  await saved(page);
  await page.goto("/plan");
  await expect(page.locator(".watch-row")).toHaveCount(1);
});

test("two tabs synchronize saved lists and conflicting edits never overwrite the database", async ({
  page,
}) => {
  await page.goto("/item/2");
  await saved(page);
  const second = await page.context().newPage();
  await second.goto("/plan");
  await saved(second);
  await page
    .getByRole("button", { name: "Add Apples 1 kg to watchlist", exact: true })
    .click();
  await saved(page);
  await expect(second.locator(".watch-row")).toHaveCount(1);
  const snapshot = await (await page.request.get("/api/user-data")).json();
  const record = snapshot.records.find(
    (r: { key: string }) => r.key === planKey,
  );
  const plan = JSON.parse(record.value);
  plan.lists[0].name = "Saved elsewhere";
  await page.request.patch("/api/user-data", {
    data: { changes: [{ ...record, value: JSON.stringify(plan) }] },
  });
  await page
    .getByRole("button", {
      name: "Remove Apples 1 kg from watchlist",
      exact: true,
    })
    .click();
  await expect(page.locator(".user-data-status")).toContainText(
    "changed in another tab",
  );
  const current = await (await page.request.get("/api/user-data")).json();
  expect(
    JSON.parse(
      current.records.find((r: { key: string }) => r.key === planKey).value,
    ).lists[0].entries,
  ).toHaveLength(1);
  await page
    .getByRole("button", { name: "Discard unsaved edits and load saved data" })
    .click();
  await saved(page);
  await expect(
    page.getByRole("button", {
      name: "Remove Apples 1 kg from watchlist",
      exact: true,
    }),
  ).toBeVisible();
  await second.close();
});

test("Your data exports personal data and restores an export into a profile", async ({
  page,
}) => {
  await page.goto("/personal-data");
  await expect(
    page.getByText("All changes saved to the database."),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export personal data", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("flyer-personal-data.json");
  await page
    .getByText("Restore personal data from an export", { exact: true })
    .click();
  await page.getByLabel("Personal data export").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        values: {
          [planKey]: JSON.stringify({
            version: 1,
            activeList: "weekly",
            lists: [
              {
                id: "weekly",
                name: "Restored groceries",
                shoppingDay: "",
                entries: [],
              },
            ],
            watches: [],
          }),
        },
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Replace matching records from export" })
    .click();
  await expect(
    page.getByText("All changes saved to the database."),
  ).toBeVisible();
  await page.goto("/plan");
  await expect(page.locator(".watch-group-heading h2")).toHaveText(
    "Restored groceries",
  );
});

test("malformed legacy imports preserve originals and can be skipped without overwriting database data", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("flyer:shopping-plan:v1", '{"version":999}'),
  );
  await page.goto("/plan");
  await expect(page.locator(".user-data-status")).toContainText(
    "unsupported format",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("flyer:shopping-plan:v1")),
  ).toBe('{"version":999}');
  const initial = await (await page.request.get("/api/user-data")).json();
  expect(initial.migrated).toBe(false);
  expect(initial.records).toHaveLength(0);
  await page
    .getByRole("button", {
      name: "Use database data without importing old browser data",
    })
    .click();
  await saved(page);
  await expect(
    page.getByRole("heading", { name: "Deal watchlist", exact: true }),
  ).toBeVisible();
  expect(
    (await (await page.request.get("/api/user-data")).json()).migrated,
  ).toBe(true);
  expect(
    await page.evaluate(() => localStorage.getItem("flyer:shopping-plan:v1")),
  ).toBe('{"version":999}');
});

test("retrying an initial load failure restores saved filters before the browsing page can save defaults", async ({
  page,
}) => {
  await page.goto("/?category=produce&sort=price");
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/user-data")).json()).records.find(
          (r: { key: string }) => r.key === "flyer:filters:v1",
        )?.value,
    )
    .toContain("category=produce");
  let offline = true;
  await page.route("**/api/user-data", (route) =>
    offline ? route.abort() : route.continue(),
  );
  await page.goto("/");
  await expect(page.locator(".user-data-status")).toContainText(
    "has not been overwritten",
  );
  offline = false;
  await page
    .locator(".user-data-status")
    .getByRole("button", { name: "Retry", exact: true })
    .click();
  await expect(page).toHaveURL(/category=produce/);
  await expect(page).toHaveURL(/sort=price/);
  await saved(page);
});

for (const width of [320, 1280]) {
  test(`saved-data overview and restore controls fit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/personal-data");
    await expect(
      page.getByText("All changes saved to the database."),
    ).toBeVisible();
    await page
      .getByText("Restore personal data from an export", { exact: true })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/personal-settings-${width}.png`,
      fullPage: true,
    });
  });
}
