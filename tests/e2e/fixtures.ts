import { test as base, expect } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs";
import { SHARED_ITEM_PROFILE } from "../../lib/user-data/contract";

// Browser profiles are separate, while listing references intentionally persist
// across them. Reset only generated shared test records between scenarios.
export const test = base.extend<{ sharedListingState: void }>({
  sharedListingState: [
    async ({ browserName }, use) => {
      void browserName;
      const file = "/tmp/flyer-web-e2e/user.db";
      if (fs.existsSync(file)) {
        const db = new Database(file);
        try {
          db.pragma("busy_timeout = 5000");
          db.transaction(() => {
            db.prepare("DELETE FROM user_records WHERE profile_id=?").run(
              SHARED_ITEM_PROFILE,
            );
            db.prepare(
              "DELETE FROM analysis_reference_history WHERE profile_id=?",
            ).run(SHARED_ITEM_PROFILE);
          })();
        } finally {
          db.close();
        }
      }
      await use();
    },
    { auto: true },
  ],
});
export { expect };
export type { Page } from "@playwright/test";

/** Desktop utilities and phone destinations share the same disclosure. */
export async function navigateViaHeader(
  page: import("@playwright/test").Page,
  name: string,
) {
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const link = nav.getByRole("link", { name, exact: true });
  if (!(await link.isVisible()))
    await nav.locator(".nav-menu > summary").click();
  await link.click();
}
