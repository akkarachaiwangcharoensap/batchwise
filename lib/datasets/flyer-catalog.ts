import { spawn } from "node:child_process";
import { pipelinePython } from "../pipeline-python";
import {
  POSTAL_PATTERN,
  validFlyerIds,
  type FlyerCatalog,
} from "../flyer-selection";
import { capabilities } from "./server";
import { RequestError } from "./security";

export function discoverFlyers(postal?: string): Promise<FlyerCatalog> {
  if (postal !== undefined && !POSTAL_PATTERN.test(postal))
    throw new RequestError(400, "Enter a valid Canadian postal code.");
  const capability = capabilities();
  if (
    !capability.enabled ||
    !(postal ? capability.flyersPostal : capability.flyers)
  )
    throw new RequestError(
      503,
      capability.reason ||
        "Flyer discovery requires enabled downloads and a location.",
    );
  return new Promise((resolve, reject) => {
    const child = spawn(
      pipelinePython(),
      ["-m", "grocery_pipeline.flyer_catalog"],
      {
        shell: false,
        env: {
          ...process.env,
          PYTHONUTF8: "1",
          FLYER_REFRESH_ENABLED: capability.flyersPostal ? "1" : "0",
          ...(postal ? { FLYER_LOCATIONS: postal } : {}),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    const fail = () =>
      reject(
        new RequestError(
          503,
          "Couldn’t load available flyers. No products were downloaded. Try again.",
        ),
      );
    const timer = setTimeout(() => {
      child.kill();
      fail();
    }, 60_000);
    child.stdout.on("data", (data: Buffer) => {
      output += data.toString();
      if (output.length > 2_000_000) {
        child.kill();
        fail();
      }
    });
    // Consume stderr without exposing upstream details or credentials to clients.
    child.stderr.resume();
    child.on("error", () => {
      clearTimeout(timer);
      fail();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        fail();
        return;
      }
      try {
        const catalog = JSON.parse(output) as FlyerCatalog;
        if (
          !Array.isArray(catalog.locations) ||
          !catalog.locations.length ||
          catalog.locations.length > 50 ||
          !catalog.locations.every((location) =>
            POSTAL_PATTERN.test(location),
          ) ||
          !Array.isArray(catalog.flyers) ||
          catalog.flyers.length > 2000 ||
          !catalog.flyers.every(
            (flyer) =>
              validFlyerIds([flyer.id]) &&
              typeof flyer.store === "string" &&
              flyer.store.length > 0 &&
              flyer.store.length <= 200 &&
              typeof flyer.merchant === "string" &&
              typeof flyer.name === "string",
          )
        )
          throw new Error("Invalid catalog");
        resolve(catalog);
      } catch {
        fail();
      }
    });
  });
}
