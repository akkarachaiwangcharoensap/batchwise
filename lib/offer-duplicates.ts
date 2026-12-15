import { MANUAL_CATEGORY_SQL } from "./category-overrides";
import { MANUAL_PRICE_SQL } from "./price-overrides";
import {
  PRODUCT_BASIS_SQL,
  PRODUCT_BRAND_SQL,
  PRODUCT_DESCRIPTION_SQL,
  PRODUCT_NAME_SQL,
  PRODUCT_PATCH_SQL,
  PRODUCT_POST_SQL,
  PRODUCT_PRICE_SQL,
  PRODUCT_UNIT_PRICE_SQL,
  PRODUCT_UNIT_SQL,
} from "./product-details";

/** Only delivery identities/images may differ; retain placement and every offer term. */
export function offerPayload(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const item = JSON.parse(raw);
    if (
      !item ||
      Array.isArray(item) ||
      typeof item !== "object" ||
      item.id == null ||
      item.flyer_id == null ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      item.price == null ||
      !["left", "right", "top", "bottom"].every(
        (key) => typeof item[key] === "number" && Number.isFinite(item[key]),
      )
    )
      return null;
    for (const key of [
      "id",
      "flyer_id",
      "image_url",
      "large_image_url",
      "cutout_image_url",
    ])
      delete item[key];
    return JSON.stringify(item, (_key, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, value[key]]),
          )
        : value,
    );
  } catch {
    return null;
  }
}

/** Watchlist presentation only: identical source terms at different page positions. */
export function repeatedOfferPayload(raw: unknown): string | null {
  const payload = offerPayload(raw);
  if (!payload) return null;
  const item = JSON.parse(payload);
  for (const key of ["left", "right", "top", "bottom"]) delete item[key];
  return JSON.stringify(item);
}

// Scope to one flyer (and thus its stores/locations). Unknown terms and all
// source/effective price, quantity and correction evidence remain significant.
export const WATCHLIST_REPEAT_KEY_SQL = `CASE WHEN i.price IS NULL OR
  trim(COALESCE(i.name,''))='' OR COALESCE(i.valid_from,f.valid_from) IS NULL OR
  COALESCE(i.valid_to,f.valid_to) IS NULL OR repeated_offer_payload(i.raw_json) IS NULL
  THEN 'item:'||i.id ELSE json_array(f.id,repeated_offer_payload(i.raw_json),
    i.name,i.brand,i.description,i.price,i.original_price,i.pre_price_text,
    i.post_price_text,i.sale_story,i.price_display,i.source_category,
    COALESCE(i.valid_from,f.valid_from),COALESCE(i.valid_to,f.valid_to),
    i.category,i.category_basis,i.category_rule,i.category_confidence,i.category_note,
    i.storage,i.storage_basis,i.calc_unit_price,i.calc_unit,i.calc_basis,
    i.link_source,CASE WHEN i.link_source='constructed' THEN NULL ELSE i.item_url END,
    ${PRODUCT_NAME_SQL},${PRODUCT_BRAND_SQL},${PRODUCT_DESCRIPTION_SQL},
    ${PRODUCT_PRICE_SQL},${PRODUCT_POST_SQL},${PRODUCT_UNIT_SQL},${PRODUCT_UNIT_PRICE_SQL},
    ${PRODUCT_BASIS_SQL},${MANUAL_PRICE_SQL},${MANUAL_CATEGORY_SQL},${PRODUCT_PATCH_SQL}) END`;

// Read-time suppression preserves source rows, saved IDs and exact item corrections.
// Require the same merchant, flyer edition, complete dates, locations, stored facts
// and payload (including page position and unknown terms). Incomplete evidence and
// conflicting corrections stay separate. Prefer a corrected row, then the latest publication.
export const VISIBLE_OFFERS_CTES = `offer_locations AS MATERIALIZED (
  SELECT flyer_id,json_group_array(location_id) AS locations
  FROM (SELECT flyer_id,location_id FROM flyer_locations ORDER BY flyer_id,location_id)
  GROUP BY flyer_id
), offer_editions AS MATERIALIZED (
  SELECT f.id,
    MIN(f.id) OVER edition AS edition_id,
    COUNT(*) OVER edition AS copies
  FROM flyers f LEFT JOIN offer_locations ol ON ol.flyer_id=f.id
  WINDOW edition AS (PARTITION BY f.merchant_id,f.name,f.valid_from,f.valid_to,
    CASE WHEN json_valid(f.raw_json) THEN json_extract(f.raw_json,'$.flyer_type_id') END,
    ol.locations,
    CASE WHEN f.valid_from IS NULL OR f.valid_to IS NULL OR
      trim(COALESCE(f.name,''))='' OR ol.locations IS NULL THEN f.id END)
), offer_copies AS (
  SELECT i.id,ROW_NUMBER() OVER (
    PARTITION BY edition.edition_id,
      CASE WHEN i.price IS NULL OR trim(COALESCE(i.name,''))='' OR
        COALESCE(i.valid_from,f.valid_from) IS NULL OR COALESCE(i.valid_to,f.valid_to) IS NULL
        THEN 'id:'||i.id ELSE COALESCE(offer_payload(i.raw_json),'id:'||i.id) END,
      json_array(i.name,i.brand,i.description,i.price,i.original_price,i.pre_price_text,
        i.post_price_text,i.sale_story,i.price_display,i.source_category,
        COALESCE(i.valid_from,f.valid_from),COALESCE(i.valid_to,f.valid_to),
        i.category,i.category_basis,i.category_rule,i.category_confidence,i.category_note,
        i.storage,i.storage_basis,i.calc_unit_price,i.calc_unit,i.calc_basis,
        i.link_source,CASE WHEN i.link_source='constructed' THEN NULL ELSE i.item_url END,
        ${PRODUCT_NAME_SQL},${PRODUCT_BRAND_SQL},${PRODUCT_DESCRIPTION_SQL},
        ${PRODUCT_PRICE_SQL},${PRODUCT_POST_SQL},${PRODUCT_UNIT_SQL},${PRODUCT_UNIT_PRICE_SQL},${PRODUCT_BASIS_SQL},
        COALESCE(${MANUAL_CATEGORY_SQL},i.category))
    ORDER BY (${MANUAL_CATEGORY_SQL} IS NOT NULL OR ${MANUAL_PRICE_SQL} IS NOT NULL OR ${PRODUCT_PATCH_SQL} IS NOT NULL) DESC,
      f.last_seen_at DESC,f.id DESC,i.id ASC
  ) AS copy_rank
  FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id
  JOIN offer_editions edition ON edition.id=f.id WHERE edition.copies>1
), visible_offers AS (
  SELECT i.id FROM items i JOIN offer_editions edition ON edition.id=i.flyer_id WHERE edition.copies=1
  UNION ALL SELECT id FROM offer_copies WHERE copy_rank=1
)`;
