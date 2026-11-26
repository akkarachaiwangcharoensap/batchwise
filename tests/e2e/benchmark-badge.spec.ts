import { test, expect } from "./fixtures";
import type { Benchmark, ItemsResponse } from "../../lib/types";

for (const width of [320, 390, 1280])
  test(`benchmark badges show readable price bars and preserve evidence at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/items?*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as ItemsResponse;
      const item = body.items.find(
        (item) => item.benchmark?.percent_difference != null,
      )!;
      const base = item.benchmark!;
      const numeric = (
        percent: number,
        extra: Partial<Benchmark> = {},
      ): Benchmark => ({
        ...base,
        source: "statscan",
        method: "exact_alias",
        match_kind: "exact",
        confidence: "high",
        product_name: "Apples",
        benchmark_price: 0.4,
        flyer_price: 0.4 * (1 + percent / 100),
        source_price: 4,
        unit: "per_100g",
        unit_quantity: 10,
        source_unit: "kg",
        percent_difference: percent,
        reference_month: "2026-10",
        geography: "Ontario",
        fallback: false,
        conditional: false,
        stale: false,
        price_assumption: undefined,
        reference_note: undefined,
        status:
          Math.abs(percent) <= 3
            ? "near_benchmark"
            : percent > 0
              ? "above_benchmark"
              : "below_benchmark",
        ...extra,
      });
      const benchmarks = [
        numeric(-50),
        numeric(20),
        numeric(0),
        numeric(0.04),
        numeric(-25, {
          confidence: "low",
          match_kind: "approximate",
          price_assumption: "Assuming $3.00 per kg",
          reference_note: "Original reference detail preserved",
          stale: true,
          conditional: true,
          fallback: true,
          geography: "Canada",
          product_name:
            "Apples with a deliberately long reference label for a narrow product card",
        }),
        {
          ...numeric(0),
          source: "custom" as const,
          method: "analysis_custom_fallback",
          product_name: "Garlic",
          percent_difference: null,
          flyer_price: null,
          reference_month: null,
          confidence: "low" as const,
          match_kind: "approximate" as const,
          reference_note:
            "Organic flyer item: check compatibility with this custom reference.",
        },
        null,
      ];
      await route.fulfill({
        response,
        json: {
          ...body,
          total: benchmarks.length,
          items: benchmarks.map((benchmark, index) => ({
            ...item,
            item_id: 1 + index,
            name: `Comparison example ${index}`,
            benchmark,
            comparison_preview: null,
            image_url: null,
            cutout_image_url: null,
          })),
        },
      });
    });
    try {
      await page.goto("/?province=ON");
      const tiles = page.locator(".tile");
      await expect(tiles).toHaveCount(7);
      const badges = page.locator(".benchmark-badge");
      await expect(badges).toHaveCount(6);
      const first = badges.nth(0);
      await expect(first.locator("summary")).toContainText("50% below");
      await expect(first.locator(".benchmark-badge__source")).toContainText(
        "StatCan avg · per kg · calculated",
      );
      const chart = first.locator(".benchmark-badge__chart");
      await expect(chart).toBeVisible();
      await expect(chart.locator('[data-price="flyer"]')).toContainText(
        "$2.00",
      );
      await expect(chart.locator('[data-price="reference"]')).toContainText(
        "$4.00",
      );
      const tracks = chart.locator(".benchmark-badge__track");
      await expect(tracks).toHaveCount(2);
      const badgeWidth = (await first.boundingBox())!.width;
      for (const track of await tracks.all()) {
        const bounds = (await track.boundingBox())!;
        expect(bounds.width).toBeGreaterThanOrEqual(badgeWidth - 24);
        expect(bounds.height).toBeGreaterThanOrEqual(12);
      }
      const fills = await tracks
        .locator(":scope > span")
        .evaluateAll((elements) =>
          elements.map((element) => element.getBoundingClientRect().width),
        );
      expect(Math.abs(fills[0] / fills[1] - 0.5)).toBeLessThan(0.01);
      expect(
        await chart
          .locator("strong")
          .first()
          .evaluate((element) =>
            parseFloat(getComputedStyle(element).fontSize),
          ),
      ).toBeGreaterThanOrEqual(14);
      await expect(
        first.locator(".benchmark-badge__details"),
      ).not.toBeVisible();
      await expect(badges.nth(1).locator("summary")).toContainText("20% above");
      await expect(badges.nth(2).locator("summary")).toContainText("0% same");
      await expect(badges.nth(3).locator("summary")).toContainText(
        "<0.1% above",
      );
      const warning = badges.nth(4);
      await expect(warning.locator("summary")).toHaveAccessibleName(
        /Assumed price, Approx\. match, Older data, Check terms, Region fallback/,
      );
      for (const label of [
        "Assumed price",
        "Approx. match",
        "Older data",
        "Check terms",
        "Region fallback",
      ])
        await expect(warning.locator("summary")).toContainText(label);
      const pending = badges.nth(5);
      await expect(pending.locator("summary")).toContainText("Check details");
      await expect(pending).not.toContainText("%");
      await expect(pending.locator("[data-price]")).toHaveCount(0);
      await expect(tiles.nth(6).locator(".benchmark-badge")).toHaveCount(0);
      const url = page.url();
      await first.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(first).toHaveAttribute("open", "");
      expect(page.url()).toBe(url);
      await expect(first.locator(".benchmark-badge__facts")).toContainText(
        "Ontario",
      );
      await expect(first.locator(".benchmark-badge__facts")).toContainText(
        "2026-10",
      );
      await expect(first.locator(".benchmark-badge__facts")).toContainText(
        "high confidence",
      );
      await expect(first.locator(".price-comparison")).toContainText("$2.00");
      await expect(first.locator(".price-comparison")).toContainText("$4.00");
      await expect(
        first.locator(".benchmark-badge__attribution"),
      ).toContainText("include sales and promotions");
      await page.keyboard.press("Enter");
      await expect(first).not.toHaveAttribute("open");
      await warning.locator("summary").click();
      await expect(warning.locator(".benchmark-badge__details")).toContainText(
        "Assuming $3.00 per kg",
      );
      await expect(warning.locator(".benchmark-badge__details")).toContainText(
        "Original reference detail preserved",
      );
      expect(
        await warning
          .locator(".benchmark-badge__details")
          .evaluate((e) => e.scrollWidth <= e.clientWidth),
      ).toBe(true);
      await warning.locator("summary").click();
      await pending.locator("summary").click();
      await expect(pending.locator(".benchmark-badge__details")).toContainText(
        "Confirm the flyer price and quantity",
      );
      await expect(pending.locator(".benchmark-badge__details")).toContainText(
        "Organic flyer item",
      );
      await pending.locator("summary").click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/benchmark-badges-${width}.png`,
      });
      await tiles.nth(0).locator("a.tile__link").click();
      await expect(page).toHaveURL(/\/item\/1\?province=ON/);
    } finally {
      await page.unrouteAll({ behavior: "wait" });
    }
  });
