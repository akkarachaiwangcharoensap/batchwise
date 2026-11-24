import type { DatasetStatus } from "./types";

/** Approximate a group's share of shared database storage, not deletion savings. */
export function storageShare(
  records: number | undefined,
  totalRecords: number | undefined,
  bytes: number | null | undefined,
): number | null {
  if (records === 0) return 0;
  if (
    records == null ||
    totalRecords == null ||
    bytes == null ||
    !Number.isFinite(records) ||
    !Number.isFinite(totalRecords) ||
    !Number.isFinite(bytes) ||
    records < 0 ||
    totalRecords <= 0 ||
    records > totalRecords ||
    bytes < 0
  )
    return null;
  return Math.round(bytes * (records / totalRecords));
}

export function groupStorage(
  status: DatasetStatus,
  dataset: "flyers" | "statscan",
  records: number | undefined,
  comparisons: number | undefined,
) {
  const overview = status.overview;
  const source = storageShare(
    records,
    dataset === "flyers"
      ? (overview?.flyerItems ?? status.flyers?.rows)
      : overview?.monthlyRecords,
    overview?.storage.find((entry) => entry.id === dataset)?.bytes,
  );
  const dependent = storageShare(
    comparisons,
    overview?.comparisonResults?.reduce((sum, entry) => sum + entry.records, 0),
    overview?.storage.find((entry) => entry.id === "benchmark")?.bytes,
  );
  return {
    source,
    comparisons: dependent,
    total: source === null || dependent === null ? null : source + dependent,
  };
}

/** Group summaries use MB/GB consistently, with small non-zero sizes kept visible. */
export function groupStorageSize(bytes: number | null | undefined) {
  if (bytes == null) return "Unavailable";
  if (bytes === 0) return "0 MB";
  if (bytes < 0.01 * 1024 ** 2) return "<0.01 MB";
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}
