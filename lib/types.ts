export interface FlyerItem {
  /** Live planner metadata; never replaces the source item ID. */
  comparison_group?: { key: string; source_item_ids: number[] };
  items_fetched_at?: string | null;
  comparison_preview?: Benchmark | null;
  provenance?: ItemProvenance;
  benchmark?: Benchmark | null;
  item_id: number;
  merchant: string;
  flyer_name: string | null;
  flyer_url: string | null;
  name: string;
  brand: string | null;
  description: string | null;
  price: number | null;
  source_price?: number | null;
  source_price_display?: string | null;
  price_key?: string;
  price_basis?: "manual" | "source" | "analysis";
  price_override?: number | null;
  product_correction?: ProductCorrection;
  comparison_choice_key?: string;
  offer_revision?: string;
  original_price: number | null;
  pre_price_text: string | null;
  post_price_text: string | null;
  sale_story: string | null;
  price_display: string | null;
  source_category: string | null;
  category: string;
  suggested_category?: string;
  category_key?: string;
  category_override?: string | null;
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
  offer_status?: "active" | "ended" | "upcoming" | "unknown";
  flyer_valid_from?: string | null;
  flyer_valid_to?: string | null;
  valid_from: string | null; // ISO, UTC
  valid_to: string | null;
}

export interface OfferQuantity {
  text: string;
  mode: "package" | "rate";
  unit: NonNullable<FlyerItem["calc_unit"]>;
  divisor: number;
}

export interface ProductChange {
  field: string;
  before: string | number | null;
  after: string | number | null;
  reason?: string;
}

export interface ProductChangeEvent {
  id: string;
  at: string;
  actor: "manual" | "ai";
  changes: ProductChange[];
}

export interface ProductCorrection {
  identity?: string;
  revision: string;
  manual_fields: string[];
  analysis_fields: string[];
  quantity: OfferQuantity | null;
  reference?: {
    product_id: string;
    series: string;
    generation: string;
    unit: string;
    category: string;
    offer_revision: string;
    replacement_eligible?: boolean;
  };
  history?: ProductChangeEvent[];
}

export interface ItemHistoryEvent {
  at: string;
  method: "manual" | "ocr_llm";
  stage: string;
  outcome: string;
  message?: string;
}
export interface ItemProvenance {
  manual_fields: ("price" | "category")[];
  automatic: {
    status:
      | "running"
      | "pending"
      | "skipped"
      | "cancelled"
      | "failed"
      | "extracted"
      | "needs_review";
    stage: string;
    updated_at: string;
    extracted_at?: string;
    analysis_snapshot?: string;
    issues_count: number;
    reason?: string;
    reference_eligible?: boolean;
    stages?: Record<string, "done" | "failed">;
  } | null;
  history?: ItemHistoryEvent[];
  proposal?: {
    clarification?: {
      text: string;
      manual?: Record<string, unknown>;
      at: string;
    };
    field_origins?: Record<string, string>;
    fields: Record<string, unknown>;
    issues: string[];
    extracted_at?: string;
    application?: {
      changes: ProductChange[];
      review: string[];
      confirmed?: string[];
      reference_status?: "updated" | "confirmed" | "review" | "excluded" | null;
    };
    evidence?: {
      verified_title?: string | null;
      verified_description?: string | null;
      verified_price?: string | null;
      ocr_excerpt?: string;
      conditions_complete?: boolean;
      model_fields?: Record<string, unknown>;
    };
    reference?: {
      status:
        "confirmed" | "review" | "abstained" | "unavailable" | "no_candidates";
      family?: string;
      series?: string;
    };
  };
}

export interface Facet {
  value: string;
  count: number;
}

export interface ItemsResponse {
  items: FlyerItem[];
  total: number;
  search?: { terms: Facet[]; focus: string | null };
  facets: {
    categories: Facet[];
    merchants: (Facet & { logoUrl?: string | null })[];
    storage: Facet[];
    comparison?: Facet[];
  };
  meta: {
    benchmarksVerified?: boolean;
    datasets?: DatasetMeta;
    totalCurrentItems: number;
    period?: "current" | "past";
    totalPeriodItems?: number;
    grouping?: "week";
    currentWeek?: string;
    pastMonths?: { month: string; items: number }[];
    pastWeeks?: import("./flyer-history").ArchiveWeek[];
    selectedWeek?: string | null;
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
  code?: string;
}

export interface ItemDetail extends FlyerItem {
  flyer_id: number;
  /** false once the flyer's valid dates have passed */
  is_current: boolean;
}

export interface Benchmark {
  reference_note?: string;
  price_assumption?: string;
  source?: "statscan" | "custom";
  unit_quantity?: number | null;
  match_kind?: "exact" | "approximate";
  product_id: string | null;
  product_name: string | null;
  method: string;
  score: number;
  confidence: "high" | "low" | "none";
  tokens: string[];
  explanation: string;
  unit: string | null;
  flyer_price: number | null;
  benchmark_price: number | null;
  source_price: number | null;
  source_unit: string | null;
  basis: string | null;
  geography: string | null;
  geography_id: string | null;
  requested_scope: string;
  fallback: boolean;
  reference_month: string | null;
  difference: number | null;
  percent_difference: number | null;
  status:
    | "below_benchmark"
    | "near_benchmark"
    | "above_benchmark"
    | "not_comparable"
    | "no_benchmark";
  reason: string;
  conditional: boolean;
  stale: boolean;
  quality_flags: string[];
  generation: string;
}
export interface DatasetMeta {
  generation: string;
  statscan: {
    finished_at: string;
    release_date: string | null;
    latest_month: string;
    rows_read: number;
    generation_id: string;
  } | null;
  matcher: {
    generation_id: string;
    finished_at: string;
    rows_read: number;
    matched: number;
    comparable: number;
    coverage: number;
    ready: boolean;
  } | null;
}
export interface RemovalTarget {
  dataset: "flyers" | "matcher" | "statscan";
  id: number;
}
export interface DataFile {
  id: string;
  name: string;
  bytes: number;
  modified_at: string;
}
export interface DatasetOverview {
  history?: {
    flyers: DatasetOverview["flyerUpdates"];
    statscan: NonNullable<DatasetOverview["monthlyUpdates"]>;
    matcher: NonNullable<DatasetOverview["comparisonUpdates"]>;
  };
  storageCleanupPending?: boolean;
  files?: {
    backups: DataFile[];
    downloads: DataFile[];
  };
  flyerItems?: number;
  monthlyRecords?: number;
  monthlyUpdates?: {
    id: number;
    finished_at: string;
    rows_read: number;
    latest_month: string;
    remaining_records: number;
    dependent_comparisons?: number;
    first_month: string | null;
    last_month: string | null;
  }[];
  comparisonUpdates?: {
    id: number;
    finished_at: string;
    rows_read: number;
    matched: number;
    comparable: number;
    remaining_items: number;
    comparison_records: number;
    archived_items: number;
    current: boolean;
  }[];
  comparisonResults?: { status: string; records: number }[];
  storage: { id: string; label: string; bytes: number | null }[];
  flyerUpdates: {
    id: number;
    started_at: string;
    finished_at: string | null;
    status: string;
    items_written: number;
    error_count: number;
    remaining_items?: number;
    dependent_comparisons?: number;
    remaining_flyers?: number;
  }[];
}
export interface DatasetStatus {
  overview?: DatasetOverview;
  registry: {
    id: string;
    label: string;
    source: string | null;
    cadence: string;
    lastSuccess: string | null;
    nextSuggested: string | null;
    status: string;
  }[];
  datasets: DatasetMeta;
  flyers: { finished_at: string | null; status: string; rows: number } | null;
  refresh: {
    enabled: boolean;
    mode: string;
    reason: string;
    flyers: boolean;
    flyersPostal?: boolean;
  };
  jobs: Job[];
  lastCheck: { checked_at: string } | null;
}
export interface Job {
  analysis_selection?: { flyerIds: string[]; categories: string[] };
  analysis_item_id?: number;
  id: string;
  dataset: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  cancel_requested?: boolean;
  stage: string;
  message: string;
  started_at: string;
  finished_at?: string;
  flyer_result?: {
    source_status: "ok" | "partial";
    comparison_status: "checked" | "failed" | "not_run";
    statscan_status?: "available" | "loaded" | "failed";
  };
  progress?: {
    stage: string;
    message: string;
    current_store: string | null;
    flyers_fetched: number;
    items_written: number;
    items_removed: number;
    errors: number;
    updated_at: string;
  };
  events?: {
    at: string;
    stage: string;
    message: string;
    item_id?: number;
    name?: string;
    merchant?: string;
  }[];
  analysis?: {
    week: string;
    total: number;
    completed: number;
    checked: number;
    flagged: number;
    errors: number;
    cache_hits: number;
    elapsed_seconds: number;
    remaining_seconds: number | null;
    outcome?: string;
    skipped_count?: number;
    current_item?: {
      item_id: number;
      name: string;
      merchant: string;
      source_url?: string;
    } | null;
  };
}

export interface BenchmarkProduct {
  product_id: string;
  display_name: string;
  original_label: string;
  canonical_unit: string | null;
  unit_quantity: number | null;
  source_unit: string | null;
  category: string;
}
export interface BenchmarkLookup {
  history: { month: string; value: number | null; flags: string }[];
  products: BenchmarkProduct[];
  generation: string;
  selected: BenchmarkProduct | null;
  observation: {
    value: number;
    canonical_price: number;
    ref_month: string;
    geography: string;
    geography_id: string;
    status: string;
    symbol: string;
    province_code: string;
  } | null;
  scope: string;
  stale: boolean;
  conditional: boolean;
  safeStoredQuantity: boolean;
  reason: string | null;
}
