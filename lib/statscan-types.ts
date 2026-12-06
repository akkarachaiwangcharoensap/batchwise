import type { BenchmarkProduct } from "./types";

export interface StatscanProduct extends BenchmarkProduct {
  member_notes: string;
}
export interface StatscanGeography {
  geography_id: string;
  original_label: string;
  kind: "country" | "province" | "city";
  province_code: string;
}
export interface StatscanSource {
  generation: string;
  firstMonth: string | null;
  latestMonth: string | null;
  observations: number;
  releaseDate: string | null;
  importedAt: string | null;
}
export interface StatscanCatalog {
  products: StatscanProduct[];
  productLabels?: Record<string, string>;
  categories: string[];
  referenceMonths: string[];
  geographies: StatscanGeography[];
  total: number;
  offset: number;
  limit: number;
  source: StatscanSource;
}
export interface StatscanObservation {
  month: string;
  value: number | null;
  canonical_price: number | null;
  status: string;
  symbol: string;
  terminated: string;
  comparable: number;
  reason: string;
  vector: string;
  coordinate: string;
}
export interface StatscanSeries {
  product: StatscanProduct;
  geography: StatscanGeography;
  history: StatscanObservation[];
  latest: StatscanObservation | null;
  source: StatscanSource;
}

export interface StatscanReferenceList {
  month?: string;
  entries: {
    product_id: string;
    product: StatscanProduct | null;
    latest: StatscanObservation | null;
    newest: StatscanObservation | null;
  }[];
  geography: StatscanGeography;
  source: StatscanSource;
}
