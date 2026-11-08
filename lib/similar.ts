// Light-weight product-name matching used to find "the same product elsewhere".

const UNIT = "fl\\.?\\s*oz|kg|lbs?|oz|ml|litres?|liters?|l|g";
const SIZE_RE = new RegExp(
  `(?:\\d+\\s*[x×]\\s*)?\\d+(?:\\.\\d+)?\\s*(?:${UNIT})\\b`,
  "gi",
);
const COUNT_RE = /\d+\s*(?:pk|packs?|ct|count|pcs?|pieces?)\b/gi;
const PRIVATE_LABEL_RE =
  /\b(?:no name|president'?s choice|pc organics|pc blue menu|pc|compliments|great value|selection|irresistibles|life brand|our finest|kirkland signature|signature select|farm boy|sensations|western family)\b/gi;
const STOP = new Set(
  `the and or with in for from of a an to on each ea per approx approximately all kind kinds variety varieties
  selected assorted select size sizes family value club pack packs pk ct count pc pcs piece pieces new product
  products canada canadian grade no fresh great premium bonus limit while supplies last brand brands assortment
  flavour flavours flavor flavors lb lbs kg g ml l oz fl`.split(/\s+/),
);

function singular(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(ches|shes|xes|oes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !/(ss|us)$/.test(w))
    return w.slice(0, -1);
  return w;
}

export function coreTokens(name: string): string[] {
  const text = name
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(PRIVATE_LABEL_RE, " ")
    .replace(SIZE_RE, " ")
    .replace(COUNT_RE, " ")
    .replace(/\d+(?:\.\d+)?\s*%?/g, " ")
    .replace(/'/g, "");
  const out: string[] = [];
  for (const raw of text.match(/[a-z]+/g) ?? []) {
    const w = singular(raw);
    if (w.length > 1 && !STOP.has(w) && !out.includes(w)) out.push(w);
  }
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Numeric fat levels and decisive product qualifiers cannot disappear during name matching. */
export function compatibleQualifiers(a: string, b: string): boolean {
  const qualifiers = (name: string) => {
    const text = name.toLowerCase();
    const percentages = [...text.matchAll(/\b\d+(?:[.,]\d+)?\s*%/g)].map((m) =>
      m[0].replace(/\s/g, "").replace(",", "."),
    );
    const words =
      text.match(
        /\b(?:organic|lactose[- ]free|skim(?:med)?|unsalted|salted|dried|canned|breast|thigh|ground|boneless|bone[- ]in)\b/g,
      ) ?? [];
    return [
      ...new Set([
        ...percentages,
        ...words.map((w) => w.replace(/[ -]/g, "").replace("skimmed", "skim")),
      ]),
    ]
      .sort()
      .join("|");
  };
  return qualifiers(a) === qualifiers(b);
}
