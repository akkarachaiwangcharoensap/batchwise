import rules from "../data/curated/product-identities.json";

const identities = rules.map((rule) => ({
  ...rule,
  regex: new RegExp(rule.pattern, "i"),
}));

export function identityCategory(name: unknown, brand: unknown): string | null {
  const text = `${typeof name === "string" ? name : ""} ${typeof brand === "string" ? brand : ""}`;
  return identities.find((rule) => rule.regex.test(text))?.category ?? null;
}
