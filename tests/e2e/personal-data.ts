import { expect, type Page } from "@playwright/test";
import type { PlannerState } from "../../lib/planner";

export async function personalRecord(page: Page, key: string) {
  await expect(page.locator(".user-data-status")).toHaveCount(0);
  const data = await (await page.request.get("/api/user-data")).json();
  return data.records.find((record: { key: string }) => record.key === key) as
    { key: string; value: string | null; version: number } | undefined;
}
export async function savedPlan(page: Page): Promise<PlannerState> {
  await expect
    .poll(async () => !!(await personalRecord(page, "flyer:shopping-plan:v1")))
    .toBe(true);
  return JSON.parse(
    (await personalRecord(page, "flyer:shopping-plan:v1"))!.value!,
  );
}
export async function editSavedPlan(
  page: Page,
  edit: (plan: PlannerState) => void,
) {
  const plan = await savedPlan(page);
  edit(plan);
  const record = (await personalRecord(page, "flyer:shopping-plan:v1"))!;
  expect(
    (
      await page.request.patch("/api/user-data", {
        data: { changes: [{ ...record, value: JSON.stringify(plan) }] },
      })
    ).ok(),
  ).toBe(true);
  await page.reload();
  await expect(
    page.getByRole("link", { name: /Deal watchlist/ }),
  ).toBeVisible();
}
