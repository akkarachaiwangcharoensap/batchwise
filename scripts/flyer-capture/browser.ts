import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import fs from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import offerPolicy from "../../data/curated/extraction-policy.json";
import { analysisIneligibility } from "../../lib/analysis-eligibility";

export const ADAPTER = "capture-4";
export const VIEWPORT = { width: 1440, height: 1200 };
const PANEL = "flipp-dialog.flipp-flyer-item-dialog[open] flipp-item-dialog";
const RESOURCE_HOSTS = [
  "flipp.com",
  "flippback.com",
  "dam.flippenterprise.net",
  "wishabi.net",
  "wishabi.ca",
  "wishabi.com",
  "cloudfront.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cookieyes.com",
  "s3.amazonaws.com",
];

export interface CaptureItem {
  key: string;
  item_id: number;
  source_item_id: string;
  source_flyer_id: string;
  name: string;
  merchant: string;
  price: number | null;
  allow_price_change?: boolean;
  analysis_categories?: string[];
  analysis_offer?: Parameters<typeof analysisIneligibility>[0];
  item_url: string | null;
  source_dates: { valid_from: string; valid_to: string };
}
export interface SourceDetails {
  id: string | number;
  flyerId: string | number;
  name: string;
  merchant: string;
  currentPrice: string | number | null;
  validFrom: string;
  validTo: string;
  displayType?: number;
  description?: string;
  saleStory?: string;
  prePriceText?: string;
  priceText?: string;
  disclaimerText?: string;
  flyerDisclaimerText?: string;
}

export class CaptureError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const normalized = (s: string) =>
  s.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("en-CA");

export function sourceUrl(item: CaptureItem): string {
  if (!item.item_url || !/^\d+$/.test(item.source_item_id))
    throw new CaptureError(
      "invalid_source_url",
      "No supported source item link.",
    );
  const url = new URL(item.item_url);
  if (
    url.protocol !== "https:" ||
    !["flipp.com", "www.flipp.com"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !new RegExp(
      `^/(?:en-ca|fr-ca)(?:/[^/]+)?/item/${item.source_item_id}(?:-[^/]*)?/?$`,
    ).test(url.pathname)
  )
    throw new CaptureError(
      "invalid_source_url",
      "Expected an HTTPS Flipp link for this exact source item.",
    );
  // Retain only the location parameter used by the original link, not arbitrary trackers.
  const postal = url.searchParams.get("postal_code");
  url.search = "";
  if (postal && /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i.test(postal))
    url.searchParams.set("postal_code", postal);
  url.hash = "";
  return url.href;
}

export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && [0, 168].includes(b)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b))
    );
  }
  // IPv4-mapped/compatible forms, loopback, ULA, link-local and multicast fail closed.
  return (
    isIP(address) === 6 &&
    /^2[0-9a-f]{3}:/i.test(address) &&
    !address.toLowerCase().startsWith("2001:db8:")
  );
}

export function allowedHost(url: URL, navigation: boolean): boolean {
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    return false;
  return navigation
    ? ["flipp.com", "www.flipp.com"].includes(url.hostname)
    : RESOURCE_HOSTS.some(
        (host) => url.hostname === host || url.hostname.endsWith("." + host),
      );
}

export function verifyProductOffer(
  details: Pick<SourceDetails, "name" | "currentPrice" | "displayType">,
): void {
  const title =
    typeof details.name === "string" ? normalized(details.name) : "";
  const price = details.currentPrice;
  const priced =
    price !== null &&
    price !== "" &&
    Number.isFinite(Number(price)) &&
    Number(price) > 0;
  if (
    !title ||
    offerPolicy.promotion_title_patterns.some((pattern) =>
      new RegExp(pattern, "iu").test(title),
    ) ||
    (offerPolicy.unpriced_annotation_types.includes(
      details.displayType ?? -1,
    ) &&
      !priced)
  )
    throw new CaptureError(
      "non_product_offer",
      "This source entry is promotional text or an unpriced flyer annotation, not a verified product offer.",
    );
}

export function verifyDetails(item: CaptureItem, details: SourceDetails): void {
  if (
    !details ||
    String(details.id) !== item.source_item_id ||
    String(details.flyerId) !== item.source_flyer_id
  )
    throw new CaptureError(
      "wrong_offer",
      "The source page identifies a different flyer or item.",
    );
  if (
    typeof details.name !== "string" ||
    typeof details.merchant !== "string" ||
    normalized(details.name) !== normalized(item.name) ||
    normalized(details.merchant) !== normalized(item.merchant)
  )
    throw new CaptureError(
      "source_changed",
      "Source product name or merchant changed.",
    );
  if (
    item.price !== null &&
    (details.currentPrice === null ||
      details.currentPrice === "" ||
      !Number.isFinite(Number(details.currentPrice)) ||
      (!item.allow_price_change &&
        Math.abs(Number(details.currentPrice) - item.price) > 0.00001))
  )
    throw new CaptureError(
      "source_changed",
      "Source price changed; capture against a refreshed listing.",
    );
  for (const [expected, actual] of [
    [item.source_dates.valid_from, details.validFrom],
    [item.source_dates.valid_to, details.validTo],
  ]) {
    if (
      !expected ||
      typeof actual !== "string" ||
      actual.slice(0, 10) !== expected
    )
      throw new CaptureError(
        "source_changed",
        "Source validity dates differ or could not be verified.",
      );
  }
}

async function dismissOverlays(page: Page): Promise<void> {
  const consent = page.locator('[data-cky-tag="notice"]');
  if (await consent.isVisible()) {
    await page
      .locator('[data-cky-tag="settings-button"]')
      .click({ force: true });
    const preferences = page.locator('[data-cky-tag="detail"]');
    await preferences.waitFor({ state: "visible" });
    for (const input of await preferences
      .locator('input[type="checkbox"]')
      .all()) {
      if ((await input.isEnabled()) && (await input.isChecked()))
        await input.uncheck({ force: true });
    }
    await preferences
      .locator('[data-cky-tag="detail-save-button"]')
      .click({ force: true });
    await preferences.waitFor({ state: "hidden" });
    await consent.waitFor({ state: "hidden" });
  }
  const promotion = page.locator(
    ".download-app-banner-button[aria-show='true']",
  );
  if (await promotion.isVisible()) await promotion.click({ force: true });
}

async function detailsFrom(page: Page): Promise<SourceDetails> {
  const raw = await page
    .locator(`${PANEL} flipp-flyer-item-structure-data`)
    .getAttribute("flyer-itemdetails");
  if (!raw || raw.length > 50_000)
    throw new CaptureError(
      "unverified_offer",
      "Source item identity metadata unavailable.",
    );
  try {
    return JSON.parse(raw);
  } catch {
    throw new CaptureError(
      "unverified_offer",
      "Source item identity metadata is invalid.",
    );
  }
}

async function ensureVisibleEvidence(page: Page, details: SourceDetails) {
  const panel = page.locator(PANEL);
  try {
    await page.waitForFunction((selector) => {
      const node = document.querySelector(selector);
      const image = node?.querySelector<HTMLImageElement>(
        ".item-info-image img",
      );
      return !!image && image.complete;
    }, PANEL);
  } catch {
    throw new CaptureError(
      "image_unavailable",
      "Source offer image is missing, too small, or did not finish loading.",
    );
  }
  const imageSize = await panel
    .locator(".item-info-image img")
    .evaluate((image: HTMLImageElement) => ({
      width: image.naturalWidth,
      height: image.naturalHeight,
    }));
  if (
    Math.min(imageSize.width, imageSize.height) < 96 ||
    Math.max(imageSize.width, imageSize.height) < 180 ||
    imageSize.width * imageSize.height < 18000
  )
    throw new CaptureError(
      "image_unavailable",
      "Source offer image is missing or below the pilot resolution threshold.",
    );
  await page.evaluate(() => document.fonts.ready);
  await dismissOverlays(page);
  const more = panel.getByText(/^(Show more|Voir plus|Afficher plus)$/i);
  for (let count = 0; count < 3 && (await more.first().isVisible()); count++) {
    await more.first().click();
  }
  if (await more.first().isVisible())
    throw new CaptureError("collapsed_terms", "Source terms remain collapsed.");
  const inspect = (node: Element, expectedName: string) => {
    const rect = node.getBoundingClientRect();
    const title = node.querySelector(".title");
    if (
      !title ||
      title.textContent?.replace(/\s+/g, " ").trim() !==
        expectedName.replace(/\s+/g, " ").trim()
    )
      return "Source title does not match verified item metadata.";
    if (
      rect.width < 600 ||
      rect.height < 250 ||
      rect.left < 0 ||
      rect.top < 0 ||
      rect.right > innerWidth ||
      rect.bottom > innerHeight
    )
      return "Offer panel is too small or outside the viewport.";
    for (const child of node.querySelectorAll<HTMLElement>(
      ".item-info,.description,.item-info-image",
    )) {
      if (
        getComputedStyle(child).overflowY !== "visible" &&
        child.scrollHeight > child.clientHeight + 3
      )
        if (
          !child.classList.contains("item-info") ||
          child.clientHeight < 120 ||
          child.scrollHeight > child.clientHeight * 4
        )
          return "Offer details cannot be covered by the bounded scroll capture.";
    }
    for (let x = 1; x < 9; x++)
      for (let y = 1; y < 7; y++) {
        const top = document.elementFromPoint(
          rect.x + (rect.width * x) / 9,
          rect.y + (rect.height * y) / 7,
        );
        if (!top || !node.contains(top))
          return "Another element obscures the offer capture.";
      }
    return null;
  };
  let problems = await panel.evaluate(inspect, details.name);
  if (problems === "Another element obscures the offer capture.") {
    // A popup or consent transition can briefly cover a panel that is already
    // visible. Wait a bounded time; never hide unknown overlays or accept one.
    const until = performance.now() + 1200;
    while (
      problems === "Another element obscures the offer capture." &&
      performance.now() < until
    ) {
      await page.waitForTimeout(100);
      await dismissOverlays(page);
      problems = await panel.evaluate(inspect, details.name);
    }
  }
  if (problems) throw new CaptureError("obscured_or_clipped", problems);
  const scroll = await panel.locator(".item-info").evaluate((node) => ({
    height: node.scrollHeight,
    viewport: node.clientHeight,
  }));
  return { imageSize, scroll };
}

export async function capturePanel(
  page: Page,
  item: CaptureItem,
  directory: string,
  progress: (stage: string) => void,
) {
  progress("waiting_for_offer");
  await page.locator(PANEL).waitFor({ state: "visible" });
  const details = await detailsFrom(page);
  verifyDetails(item, details);
  verifyProductOffer(details);
  progress("checking_capture");
  const layout = await ensureVisibleEvidence(page, details);
  const evidence: Record<string, unknown> = {
    source: "flipp_item_popup",
    eligibility_policy: offerPolicy.version,
    source_display_type: details.displayType ?? null,
    source_url: page.url(),
    title: details.name,
    merchant: details.merchant,
    source_item_id: String(details.id),
    source_flyer_id: String(details.flyerId),
    price: details.currentPrice,
    valid_from: details.validFrom,
    valid_to: details.validTo,
    text: (await page.locator(PANEL).innerText()).slice(0, 15_000),
    viewport: VIEWPORT,
    device_scale_factor: 2,
    adapter: ADAPTER,
    conditions_complete: false,
    review_required: true,
    image_dimensions: layout.imageSize,
    popup_scroll: layout.scroll,
  };
  for (const key of [
    "description",
    "saleStory",
    "prePriceText",
    "priceText",
    "disclaimerText",
    "flyerDisclaimerText",
  ] as const)
    evidence[key] =
      typeof details[key] === "string" ? details[key]!.slice(0, 10_000) : null;
  progress("saving_screenshot");
  const sourceText = await page.locator(`${PANEL} .item-info`).textContent();
  const positions = [0];
  const maximum = Math.max(0, layout.scroll.height - layout.scroll.viewport);
  while (positions[positions.length - 1] < maximum)
    positions.push(
      Math.min(
        maximum,
        positions[positions.length - 1] +
          Math.floor(layout.scroll.viewport * 0.5),
      ),
    );
  if (positions.length > 6)
    throw new CaptureError(
      "obscured_or_clipped",
      "Offer exceeds the scroll capture budget.",
    );
  const screenshots = [];
  for (const [index, offset] of positions.entries()) {
    await page.locator(`${PANEL} .item-info`).evaluate((node, top) => {
      node.scrollTop = top;
      return node.scrollTop;
    }, offset);
    // The source changes its header height on scroll; settle it without altering source markup.
    await page
      .locator(PANEL)
      .screenshot({ animations: "disabled", timeout: 10000 });
    const scrollState = await page.locator(`${PANEL} .item-info`).evaluate(
      (node, last) => {
        if (last) node.scrollTop = node.scrollHeight - node.clientHeight;
        return {
          top: node.scrollTop,
          maximum: Math.max(0, node.scrollHeight - node.clientHeight),
        };
      },
      index === positions.length - 1,
    );
    const actual = scrollState.top;
    if (Math.abs(actual - offset) > 2 && scrollState.maximum > 2)
      throw new CaptureError(
        "obscured_or_clipped",
        "Offer could not be scrolled to the expected position.",
      );
    const bytes = await page
      .locator(PANEL)
      .screenshot({ animations: "disabled", timeout: 10000 });
    const currentDetails = await detailsFrom(page);
    verifyDetails(item, currentDetails);
    const current = await ensureVisibleEvidence(page, currentDetails);
    if (
      (current.scroll.height - current.scroll.viewport > 2 &&
        Math.abs(
          current.scroll.height -
            current.scroll.viewport -
            (layout.scroll.height - layout.scroll.viewport),
        ) > 2) ||
      current.scroll.viewport < layout.scroll.viewport * 0.5 ||
      (await page.locator(`${PANEL} .item-info`).textContent()) !==
        sourceText ||
      JSON.stringify(currentDetails) !== JSON.stringify(details)
    )
      throw new CaptureError(
        "source_changed",
        `Source changed during capture (height ${layout.scroll.height}/${current.scroll.height}, text ${(await page.locator(`${PANEL} .item-info`).textContent()) !== sourceText}, metadata ${JSON.stringify(currentDetails) !== JSON.stringify(details)}).`,
      );
    const filename = item.key + (index ? `-${index}` : "") + ".png";
    const target = path.join(directory, filename);
    await fs.writeFile(target + ".tmp", bytes, { mode: 0o600 });
    await fs.rename(target + ".tmp", target);
    screenshots.push({
      screenshot: filename,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
      scroll_top: actual,
    });
    if (current.scroll.height <= current.scroll.viewport + 2) break;
  }
  evidence.popup_scroll_complete = true;
  return {
    status: "captured",
    code: "review_required",
    message:
      "Offer screenshot saved; review legibility and complete terms before extraction.",
    ...screenshots[0],
    screenshots,
    captured_at: new Date().toISOString(),
    evidence,
  };
}

export async function captureOffer(
  browser: Browser,
  item: CaptureItem,
  directory: string,
  timeout: number,
  progress: (stage: string) => void,
) {
  const started = performance.now();
  const ineligible =
    item.analysis_offer &&
    analysisIneligibility(
      item.analysis_offer,
      Date.now(),
      item.analysis_categories,
    );
  if (ineligible)
    return {
      status: "failed",
      code: "analysis_ineligible",
      message: ineligible,
      duration_ms: 0,
    };
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
    locale: "en-CA",
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(Math.min(timeout, 20_000));
  page.setDefaultNavigationTimeout(Math.min(timeout, 25_000));
  const addresses = new Map<string, Promise<boolean>>();
  const debug = (message: string) => {
    if (process.env.FLYER_CAPTURE_DEBUG === "1")
      process.stderr.write(message + "\n");
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await context.route("**/*", async (route) => {
      const request = route.request();
      let url: URL;
      try {
        url = new URL(request.url());
      } catch {
        return route.abort();
      }
      if (
        !allowedHost(url, request.isNavigationRequest()) ||
        ["media", "websocket"].includes(request.resourceType())
      ) {
        debug(`Blocked resource: ${url.origin}${url.pathname}`);
        return route.abort();
      }
      let allowed = addresses.get(url.hostname);
      if (!allowed) {
        allowed = lookup(url.hostname, { all: true })
          .then(
            (entries) =>
              entries.length > 0 &&
              entries.every((e) => publicAddress(e.address)),
          )
          .catch(() => false);
        addresses.set(url.hostname, allowed);
      }
      if (!(await allowed)) {
        debug(`Blocked DNS: ${url.hostname}`);
        return route.abort();
      }
      return route.continue();
    });
    await page.routeWebSocket("**/*", (socket) => socket.close());
    const result = await Promise.race([
      (async () => {
        if (
          item.analysis_offer &&
          analysisIneligibility(
            item.analysis_offer,
            Date.now(),
            item.analysis_categories,
          )
        )
          throw new CaptureError(
            "analysis_ineligible",
            "This offer is no longer eligible for analysis.",
          );
        progress("opening");
        const response = await page.goto(sourceUrl(item), {
          waitUntil: "domcontentloaded",
        });
        if (!response || !response.ok())
          throw new CaptureError(
            "source_unavailable",
            "Source page did not return a successful response.",
          );
        try {
          sourceUrl({ ...item, item_url: page.url() });
        } catch {
          throw new CaptureError(
            "wrong_offer",
            "Source redirected away from the requested item.",
          );
        }
        return capturePanel(page, item, directory, progress);
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new CaptureError(
                "timeout",
                "Source offer did not become capturable within the item budget.",
              ),
            ),
          timeout,
        );
      }),
    ]);
    return { ...result, duration_ms: Math.round(performance.now() - started) };
  } catch (error) {
    debug(String(error));
    return {
      status: "failed",
      code: error instanceof CaptureError ? error.code : "browser_error",
      message:
        error instanceof CaptureError
          ? error.message
          : "Browser capture failed; source may be unavailable or its layout changed.",
      duration_ms: Math.round(performance.now() - started),
    };
  } finally {
    if (timer) clearTimeout(timer);
    await context.close();
  }
}
