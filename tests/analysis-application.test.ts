import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET as profileSnapshot } from "../app/api/user-data/route";
import { choiceKey } from "../lib/benchmark-display";
import { getItem } from "../lib/query";
import {
  prepareReferenceReplacement,
  saveReferenceReplacement,
  referenceReplacementStatus,
} from "../lib/user-data/reference-replacement";
import {
  newProfile,
  openUserDb,
  profileHash,
  PROFILE_COOKIE,
  readUserData,
  writeUserData,
} from "../lib/user-data/server";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "analysis-application-"));
const python = path.resolve(".venv/bin/python");
Object.assign(process.env, {
  FLYER_DB: path.join(root, "flyers.db"),
  STATSCAN_DB: path.join(root, "statscan.db"),
  BENCHMARK_DB: path.join(root, "benchmark.db"),
  USER_DB: path.join(root, "user.db"),
  PIPELINE_STATE_DIR: path.join(root, "state"),
  PIPELINE_RAW_DIR: path.join(root, "raw"),
  FLYER_PRICE_OVERRIDES: path.join(root, "prices.json"),
  FLYER_CATEGORY_OVERRIDES: path.join(root, "categories.json"),
});
execFileSync(python, ["-m", "tests.setup_fixture", root]);
execFileSync(python, ["-m", "tests.replay_item_analysis", "prepare", root]);
after(() => fs.rmSync(root, { recursive: true, force: true }));

for (const [id, previousProduct, expectedProduct] of [
  [2, "", "38"],
  [3, "21", ""],
  [3, "custom:mistake", ""],
] as const) {
  test(`${id === 2 ? "Mushroom analysis applies" : "Excluded AirTag preserves"} the ${previousProduct.startsWith("custom:") ? "custom" : "StatCan"} reference decision after analysis`, async () => {
    const db = openUserDb();
    try {
      const token = newProfile(db),
        profile = profileHash(token),
        reader = profileHash(newProfile(db));
      const item = getItem(id, "", "ON")!;
      const key = choiceKey(item);
      writeUserData(db, profile, [
        {
          key,
          version:
            readUserData(db, profile).records.find((row) => row.key === key)
              ?.version ?? 0,
          value: JSON.stringify({
            referenceMode: "manual",
            source: previousProduct.startsWith("custom:")
              ? "custom"
              : previousProduct
                ? "statscan"
                : "none",
            ...(previousProduct.startsWith("custom:")
              ? {
                  customReference: {
                    id: previousProduct,
                    name: "Apple estimate",
                    price: 5,
                    quantity: 1,
                    unit: "kg",
                    date: "",
                    area: "",
                    notes: "",
                  },
                }
              : {}),
            productId: previousProduct,
            kind: "approximate",
            quantity: "",
            quantityUnit: "lb",
            pricingMode: "stored",
            generation: "",
            benchmark: null,
          }),
        },
      ]);
      if (id === 3) {
        const result = JSON.parse(
          execFileSync(
            python,
            ["-m", "tests.replay_item_analysis", "analyze", root, String(id)],
            { encoding: "utf8" },
          ),
        );
        assert.equal(result.enrichment_status, "failed");
        assert.equal(result.code, "unsupported_category");
        assert.equal(
          JSON.parse(
            readUserData(db, reader).records.find((row) => row.key === key)!
              .value!,
          ).productId,
          previousProduct,
        );
        return;
      }
      const intent = prepareReferenceReplacement(db, profile, item, "", "ON")!;
      assert.ok(intent);
      const jobId = randomUUID();
      saveReferenceReplacement(db, profile, intent, jobId);
      const result = JSON.parse(
        execFileSync(
          python,
          ["-m", "tests.replay_item_analysis", "analyze", root, String(id)],
          { encoding: "utf8" },
        ),
      );
      assert.equal(result.enrichment_status, "done");
      const jobFile = path.join(root, "state/jobs", jobId + ".json");
      fs.mkdirSync(path.dirname(jobFile), { recursive: true });
      fs.writeFileSync(
        jobFile,
        JSON.stringify({
          id: jobId,
          dataset: "enrichment",
          status: "done",
          analysis_item_id: id,
          result,
        }),
      );
      const response = await profileSnapshot(
        new NextRequest("http://localhost:3000/api/user-data", {
          headers: { cookie: PROFILE_COOKIE + "=" + token },
        }),
      );
      assert.equal(response.status, 200);
      const choice = JSON.parse(
        readUserData(db, reader).records.find((row) => row.key === key)!.value!,
      );
      assert.equal(choice.productId, expectedProduct);
      assert.equal(
        referenceReplacementStatus(db, profile, id)?.status,
        "updated",
      );
      const updated = getItem(id, "", "ON")!;
      if (id === 2) {
        assert.equal(updated.benchmark?.product_id, "38");
        assert.equal(
          updated.product_correction?.reference?.replacement_eligible,
          true,
        );
        assert.equal(
          updated.provenance?.proposal?.reference?.family,
          "Mushrooms",
        );
      }
    } finally {
      db.close();
    }
  });
}
