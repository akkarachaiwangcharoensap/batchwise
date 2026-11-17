import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/capture",
  workers: 1,
  fullyParallel: false,
  timeout: 15000,
  use: {
    browserName: "chromium",
    viewport: { width: 1440, height: 1200 },
    deviceScaleFactor: 2,
  },
});
