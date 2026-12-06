export const REFERENCE_AREAS = [
  { code: "CA", name: "Canada" },
  { code: "AB", name: "Alberta" },
  { code: "BC", name: "British Columbia" },
  { code: "MB", name: "Manitoba" },
  { code: "NB", name: "New Brunswick" },
  { code: "NL", name: "Newfoundland and Labrador" },
  { code: "NS", name: "Nova Scotia" },
  { code: "ON", name: "Ontario" },
  { code: "PE", name: "Prince Edward Island" },
  { code: "QC", name: "Quebec" },
  { code: "SK", name: "Saskatchewan" },
] as const;
export function referenceArea(value: string): string {
  return REFERENCE_AREAS.some((a) => a.code === value) ? value : "";
}
export function isReferenceMonth(value: string | null): value is string {
  return value !== null && /^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(value);
}
export function referenceMonth(month: string | null): string {
  return month
    ? new Intl.DateTimeFormat("en-CA", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(month + "-01T00:00:00Z"))
    : "Period unavailable";
}
export const PROVINCE_PREF = "flyer:reference-province:v1";
