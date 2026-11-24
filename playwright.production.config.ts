import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const webServer = Array.isArray(config.webServer)
  ? config.webServer[0]
  : config.webServer;

export default defineConfig({
  ...config,
  webServer: {
    ...webServer,
    command:
      ".venv/bin/python -m tests.setup_fixture /tmp/flyer-web-e2e && npm run start:local -- --port 3101",
    env: {
      ...webServer?.env,
      NEXT_DIST_DIR: ".next-build",
    },
  },
});
