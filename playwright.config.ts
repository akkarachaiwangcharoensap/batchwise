import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://127.0.0.1:3101", browserName: "chromium" },
  webServer: {
    command:
      ".venv/bin/python -m tests.setup_fixture /tmp/flyer-web-e2e && npm run dev:local -- --port 3101",
    url: "http://127.0.0.1:3101",
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      FLYER_PRICE_OVERRIDES: "/tmp/flyer-web-e2e/item-prices.json",
      FLYER_CATEGORY_OVERRIDES: "/tmp/flyer-web-e2e/item-categories.json",
      NEXT_DIST_DIR: ".next-e2e",
      FLYER_DB: "/tmp/flyer-web-e2e/flyers.db",
      USER_DB: "/tmp/flyer-web-e2e/user.db",
      STATSCAN_DB: "/tmp/flyer-web-e2e/statscan.db",
      BENCHMARK_DB: "/tmp/flyer-web-e2e/benchmark.db",
      PIPELINE_STATE_DIR: "/tmp/flyer-web-e2e/state",
      PIPELINE_RAW_DIR: "/tmp/flyer-web-e2e/raw",
    },
  },
});
