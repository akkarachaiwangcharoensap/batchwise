import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captureOffer,
  allowedHost,
  publicAddress,
  sourceUrl,
  verifyDetails,
  type CaptureItem,
  type SourceDetails,
} from "../scripts/flyer-capture/browser";

export const item: CaptureItem = {
  key: "a".repeat(64),
  item_id: 1,
  source_item_id: "123",
  source_flyer_id: "456",
  name: "Pommes 1 kg",
  merchant: "Fixture Store",
  price: 2.99,
  item_url:
    "https://flipp.com/en-ca/item/123-pommes?postal_code=K1N7K8&tracker=remove",
  source_dates: { valid_from: "2026-11-12", valid_to: "2026-11-18" },
};
export const details: SourceDetails = {
  id: 123,
  flyerId: 456,
  name: item.name,
  merchant: item.merchant,
  currentPrice: "2.99",
  validFrom: "2026-11-12T00:00:00Z",
  validTo: "2026-11-18T23:59:59Z",
  description: "1 kg",
};

test("capture links must identify the exact source item and cannot redirect to arbitrary destinations", () => {
  assert.equal(
    sourceUrl(item),
    "https://flipp.com/en-ca/item/123-pommes?postal_code=K1N7K8",
  );
  for (const url of [
    "http://flipp.com/en-ca/item/123",
    "https://flipp.com.evil.com/en-ca/item/123",
    "https://flipp.com/en-ca/item/1234",
    "https://127.0.0.1/en-ca/item/123",
    "https://user@flipp.com/en-ca/item/123",
    "https://flipp.com:8000/en-ca/item/123",
    "file:///tmp/image.png",
  ]) {
    assert.throws(() => sourceUrl({ ...item, item_url: url }));
  }
  assert.equal(
    allowedHost(new URL("https://cdn-gateflipp.flippback.com/data"), false),
    true,
  );
  assert.equal(
    allowedHost(new URL("https://cdn-gateflipp.flippback.com/data"), true),
    false,
  );
  assert.equal(
    allowedHost(new URL("https://f.wishabi.net.evil.com/image"), false),
    false,
  );
});

test("capture identity checks reject other editions, product changes, unknown prices and mismatched dates", () => {
  assert.doesNotThrow(() => verifyDetails(item, details));
  for (const change of [
    { id: 124 },
    { flyerId: 457 },
    { name: "Apple juice" },
    { merchant: "Other Store" },
    { currentPrice: "3.99" },
    { currentPrice: null },
    { currentPrice: "" },
    { currentPrice: "not a price" },
    { validTo: "2026-12-18" },
    { validFrom: "" },
  ]) {
    assert.throws(() => verifyDetails(item, { ...details, ...change }));
  }
});

test("asset routing rejects local and private network addresses", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.0.1",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "garbage",
  ])
    assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress("8.8.8.8"), true);
  assert.equal(publicAddress("2606:4700:4700::1111"), true);
});

test("product verification rejects promotion/annotation entries but retains unpriced real products", async () => {
  const { verifyProductOffer } =
    await import("../scripts/flyer-capture/browser");
  for (const offer of [
    { name: "Earn 20,000 PC Optimum points", currentPrice: 20, displayType: 1 },
    { name: "Raise the bubbly bar", currentPrice: null, displayType: 7 },
    { name: "Bannière Produits d’ici", currentPrice: null, displayType: 5 },
    { name: "TOUS LES DÉTAILS", currentPrice: 2.19, displayType: 5 },
    { name: "22", currentPrice: 22, displayType: 7 },
  ])
    assert.throws(
      () => verifyProductOffer(offer),
      /promotional text|annotation/,
    );
  for (const offer of [
    { name: "Pommes 1 kg", currentPrice: null, displayType: 1 },
    { name: "Blueberry Protein Muffins", currentPrice: null, displayType: 1 },
    {
      name: "T-fal 20-Piece Ceramic Cookware Set",
      currentPrice: 139.99,
      displayType: 5,
    },
  ])
    assert.doesNotThrow(() => verifyProductOffer(offer));
  assert.equal(
    sourceUrl({
      ...item,
      source_item_id: "1052936844",
      item_url:
        "https://flipp.com/en-ca/item/1052936844-avocats-produit-du-mexique-mangues-rouges-ou-kiwis?postal_code=K1N7K8",
    }),
    "https://flipp.com/en-ca/item/1052936844-avocats-produit-du-mexique-mangues-rouges-ou-kiwis?postal_code=K1N7K8",
  );
});

test("analysis capture rechecks expiry before opening a queued offer", async () => {
  const browser = {
    newContext: () => {
      throw new Error("Ineligible offer opened a browser context");
    },
  };
  const result = await captureOffer(
    browser as unknown as Parameters<typeof captureOffer>[0],
    {
      ...item,
      analysis_offer: {
        category: "produce",
        valid_from: "2000-01-01",
        valid_to: "2099-01-01",
        flyer_valid_from: "2000-01-01",
        flyer_valid_to: "2000-01-02",
      },
    },
    "/unused",
    5000,
    () => assert.fail("Ineligible offer navigated"),
  );
  assert.equal(result.code, "analysis_ineligible");
  assert.equal(result.status, "failed");
});
