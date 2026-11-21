import { test, expect } from "./fixtures";
import Database from "better-sqlite3";

for (const scenario of ["non-produce", "expired"] as const)
  test(`analysis controls and API reject ${scenario} offers`, async ({
    page,
  }) => {
    test.slow();
    const source = new Database("/tmp/flyer-web-e2e/flyers.db");
    const row = source
      .prepare(
        `SELECT i.category,i.valid_from AS item_from,i.valid_to AS item_to,
      f.id AS flyer_id,f.valid_from,f.valid_to FROM items i JOIN flyers f ON f.id=i.flyer_id WHERE i.id=344`,
      )
      .get() as {
      category: string;
      item_from: string | null;
      item_to: string | null;
      flyer_id: number;
      valid_from: string;
      valid_to: string;
    };
    try {
      if (scenario === "non-produce")
        source
          .prepare("UPDATE items SET category='household' WHERE id=344")
          .run();
      else {
        source
          .prepare("UPDATE flyers SET valid_to='2000-01-01' WHERE id=?")
          .run(row.flyer_id);
        source
          .prepare(
            "UPDATE items SET valid_from='2000-01-01',valid_to='2099-01-01' WHERE id=344",
          )
          .run();
      }
      await page.goto("/item/344?tab=analysis");
      await expect(
        page.getByRole("tab", { name: "AI analysis", exact: true }),
      ).toBeVisible({
        timeout: 45000,
      });
      const reason =
        scenario === "non-produce"
          ? "This category isn’t included in AI analysis."
          : "AI analysis requires an active, non-expired flyer and offer.";
      await expect(page.getByText(reason, { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: /Analyze item|Analyze again/,
          exact: true,
        }),
      ).toBeDisabled();
      const status = await (
        await page.request.get("/api/items/344/analysis")
      ).json();
      const response = await page.request.post("/api/items/344/analysis", {
        headers: { origin: "http://127.0.0.1:3101" },
        data: { action: "restart", key: status.item.category_key },
      });
      expect(response.status()).toBe(409);
      expect((await response.json()).error).toBe(reason);
    } finally {
      source
        .prepare(
          "UPDATE items SET category=?,valid_from=?,valid_to=? WHERE id=344",
        )
        .run(row.category, row.item_from, row.item_to);
      source
        .prepare("UPDATE flyers SET valid_from=?,valid_to=? WHERE id=?")
        .run(row.valid_from, row.valid_to, row.flyer_id);
      source.close();
    }
  });

test("new grocery categories expose the shared analysis controls", async ({
  page,
}) => {
  test.slow();
  const source = new Database("/tmp/flyer-web-e2e/flyers.db");
  const original = (
    source.prepare("SELECT category FROM items WHERE id=344").get() as {
      category: string;
    }
  ).category;
  await page.route("**/api/items/344/analysis", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { ...body, enabled: true, mode: "local", reason: "" },
    });
  });
  try {
    for (const category of ["meat", "seafood", "dairy_eggs", "canned_jarred"]) {
      source.prepare("UPDATE items SET category=? WHERE id=344").run(category);
      await page.goto("/item/344?tab=analysis");
      await expect(
        page.getByRole("tab", { name: "AI analysis", exact: true }),
      ).toBeVisible({
        timeout: 45000,
      });
      await expect(
        page.getByRole("button", { name: "Analyze item", exact: true }),
      ).toBeEnabled();
      await expect(
        page.getByText("This category isn’t included in AI analysis.", {
          exact: true,
        }),
      ).toHaveCount(0);
    }
  } finally {
    source.prepare("UPDATE items SET category=? WHERE id=344").run(original);
    source.close();
  }
});
