/** Fixed browser worker protocol; invoked by the locked Python pilot, never a web request. */
import fs from "node:fs";
import { chromium } from "@playwright/test";
import { captureOffer, type CaptureItem } from "./flyer-capture/browser";

const emit = (value: object) =>
  process.stdout.write(JSON.stringify(value) + "\n");
async function main() {
  const input = JSON.parse(fs.readFileSync(0, "utf8")) as {
    directory: string;
    timeout: number;
    items: CaptureItem[];
  };
  if (
    !Array.isArray(input.items) ||
    !input.items.length ||
    input.items.length > 100 ||
    !Number.isInteger(input.timeout) ||
    input.timeout < 5000 ||
    input.timeout > 90_000 ||
    input.items.some((item) => !/^[a-f0-9]{64}$/.test(item.key))
  )
    throw new Error("Invalid capture worker input.");
  const browser = await chromium.launch({ headless: true });
  emit({
    kind: "runtime",
    browser: browser.version(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  });
  const stop = () => {
    void browser.close();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    for (const item of input.items) {
      const progress = (stage: string) =>
        emit({ kind: "progress", stage, item_id: item.item_id, key: item.key });
      const result = await captureOffer(
        browser,
        item,
        input.directory,
        input.timeout,
        progress,
      );
      emit({ kind: "result", key: item.key, item_id: item.item_id, ...result });
    }
  } finally {
    await browser.close();
    process.removeListener("SIGTERM", stop);
    process.removeListener("SIGINT", stop);
  }
}
main().catch((error) => {
  process.stderr.write(
    `Capture worker failed: ${error instanceof Error ? error.message : "unknown error"}\n`,
  );
  process.exitCode = 1;
});
