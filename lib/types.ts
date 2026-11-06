export interface FlyerItem {
  item_id: number;
  merchant: string;
  flyer_name: string | null;
  flyer_url: string | null;
  name: string;
  brand: string | null;
  description: string | null;
  price: number | null;
  original_price: number | null;
  pre_price_text: string | null;
  post_price_text: string | null;
  sale_story: string | null;
  price_display: string | null;
  source_category: string | null;
  category: string;
  category_basis: string | null;
  category_rule: string | null;
  category_confidence: "high" | "medium" | "low" | null;
  category_note: string | null;
  storage: "fresh" | "frozen" | "shelf_stable" | "unknown";
  storage_basis: "explicit" | "inferred" | "assumed" | "none" | null;
  calc_unit_price: number | null;
  calc_unit: "per_100g" | "per_100ml" | "per_each" | null;
  calc_basis: string | null;
  image_url: string | null;
  cutout_image_url: string | null;
  item_url: string | null;
  link_source: "api" | "constructed" | null;
  valid_from: string | null; // ISO, UTC
  valid_to: string | null;
}

export interface Facet {
  value: string;
  count: number;
}

export interface ItemsResponse {
  items: FlyerItem[];
  total: number;
  facets: { categories: Facet[]; merchants: Facet[]; storage: Facet[] };
  meta: {
    totalCurrentItems: number;
    locations: { postal_code: string; region_slug: string | null }[];
    lastRun: {
      finished_at: string; // ISO, UTC
      status: string;
      flyers_fetched: number;
      error_count: number;
    } | null;
  };
}

export interface ApiError {
  error: string;
  hint?: string;
}

export interface ItemDetail extends FlyerItem {
  flyer_id: number;
  /** false once the flyer's valid dates have passed */
  is_current: boolean;
}
