import type { Page } from "./fixtures";

/** Metadata-only response: tests must still explicitly choose and download. */
export async function mockFlyerCatalog(page: Page) {
  await page.route("**/api/datasets/flyers/catalog?*", (route) =>
    route.fulfill({
      json: {
        locations: [
          new URL(route.request().url()).searchParams.get("postal") || "K1A0B1",
        ],
        flyers: [
          {
            id: "1",
            store: "fixture market",
            merchant: "Fixture Market",
            name: "Weekly",
            validFrom: null,
            validTo: null,
          },
        ],
      },
    }),
  );
}
