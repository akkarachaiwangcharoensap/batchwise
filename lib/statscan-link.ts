const TABLE_URL = "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action";

/** StatCan source member IDs, not our province abbreviations or display names. */
export function statscanProductUrl(
  productId: string,
  geographyId?: string | null,
): string {
  const params = new URLSearchParams({ pid: "1810024501" });
  if (/^\d+$/.test(productId)) params.set("pickMembers[1]", `2.${productId}`);
  if (geographyId && /^\d+$/.test(geographyId))
    params.set("pickMembers[0]", `1.${geographyId}`);
  return `${TABLE_URL}?${params}`;
}
