/** Public, declarative dataset names, sources and refresh actions. No executable paths or secrets. */
export const DATASET_REGISTRY = [
  {
    id: "flyers",
    label: "Flyers",
    action: "Refresh flyers",
    source: "https://flipp.com/en-ca",
    cadence: "Weekly",
    checkDays: 7,
  },
  {
    id: "statscan",
    label: "Statistics Canada",
    action: "Refresh StatCan data",
    source: "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501",
    cadence: "Check weekly; releases monthly",
    checkDays: 7,
  },
  {
    id: "matcher",
    label: "Benchmark matching",
    action: "Re-run matching",
    source: null,
    cadence: "After either source changes",
    checkDays: null,
  },
] as const;
