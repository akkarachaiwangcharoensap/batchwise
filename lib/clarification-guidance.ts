/** Advisory writing help, not an extraction result or a requirement to fill every field. */
export function clarificationGuidance(text: string) {
  if (!text.trim()) return "";
  const hasPrice =
    /(?:\$\s*\d|\d\s*(?:\$|¢)|\d(?:[.,]\d+)?\s*(?:dollars?|CAD)\b)/i.test(text);
  const hasQuantity =
    /\b\d+(?:[.,]\d+)?\s*(?:kg|g|lbs?|oz|mL|L|ea|each|ct|count|pcs?|pieces?|grams?|kilograms?|pounds?|ounces?|millilit(?:res?|ers?)|lit(?:res?|ers?))\b|\bdozen\b|(?:\bper\b|\bpar\b|\/|\bby\s+(?:the\s+)?|\bpricing unit\s*:)\s*(?:\d+(?:[.,]\d+)?\s*)?(?:kg|g|lbs?|oz|mL|L|ea|each|pounds?|kilograms?|grams?|lit(?:res?|ers?))\b/i.test(
      text,
    );
  if (hasPrice && hasQuantity) return "";
  const missing = [
    !hasPrice && "a price",
    !hasQuantity && "a package size or pricing unit",
  ].filter(Boolean);
  return `For a price comparison, include ${missing.join(" and ")}. You can still update the product alone.`;
}

/** Give a useful next step before exposing detailed pipeline diagnostics. */
export function clarificationNextStep(notes: string[]) {
  if (notes.some((note) => /newer manual/i.test(note)))
    return "Your newer manual correction was kept. Update this description if you want to replace it.";
  const steps: string[] = [];
  if (notes.some((note) => /product|title|identity|name/i.test(note)))
    steps.push("Describe one product clearly.");
  if (notes.some((note) => /\bprice\b|pricing(?!\s+unit)/i.test(note)))
    steps.push("Include one price, such as $2.99.");
  if (notes.some((note) => /quantity|size|weight|unit/i.test(note)))
    steps.push(
      "Add one package size or pricing unit, such as 500 g or per lb.",
    );
  return steps.join(" ") || "Review the remaining details below.";
}
