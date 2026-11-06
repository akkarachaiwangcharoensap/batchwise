"""Precision-first identities and hard disqualifications; overrides cannot bypass units."""

from __future__ import annotations

import re
from grocery_pipeline.matcher.normalize import tokens

NON_FOOD = {"household", "personal_care", "baby", "pet", "apparel", "general_merchandise", "uncategorized"}
UNSAFE = re.compile(
    r"\d,\d|\d\s*/\s*\d|\d\s*(?:g|kg|ml|l)\s*/\s*\d|\d\s*[-–]\s*\d|\d\s*(?:g|kg|ml|l)\s*[-–]|\b(?:from|starting at|up to|jusqu|or|ou)\b",
    re.I,
)
CONDITIONAL = re.compile(r"\b(?:member|limit|when you buy|minimum|must buy)\b|\d\s*(?:/|for)\s*\$", re.I)
RESTRICTED = {
    "organic",
    "lactose",
    "free",
    "skim",
    "skimmed",
    "boneless",
    "skinless",
    "marinated",
    "seasoned",
    "breaded",
    "stuffed",
    "cooked",
    "smoked",
    "flavoured",
    "chocolate",
    "protein",
    "powder",
    "concentrate",
    "concentrated",
    "instant",
    "baby",
    "infant",
    "sauce",
    "juice",
    "canned",
    "frozen",
    "sweet",
    "brown",
    "white",
    "whole",
    "ground",
    "rib",
    "sirloin",
    "striploin",
    "loin",
    "shoulder",
    "breast",
    "thigh",
    "drumstick",
    "stew",
    "romaine",
    "iceberg",
    "soy",
    "nut",
    "almond",
    "oat",
    "peanut",
    "cream",
    "butter",
    "cheese",
    "yogurt",
    "beef",
    "pork",
    "chicken",
    "turkey",
    "salmon",
    "tuna",
    "shrimp",
}


def safe_quantity(item: dict) -> str | None:
    text = " ".join(
        str(item.get(k) or "")
        for k in ["name", "description", "pre_price_text", "post_price_text", "sale_story"]
    )
    if UNSAFE.search(text):
        return "The offer has an ambiguous quantity, range or alternative product."
    if item.get("calc_unit_price") is None or not item.get("calc_unit"):
        return "No explicit comparable weight, volume or count was found."
    if item["calc_unit_price"] <= 0:
        return "The calculated unit price is not positive."
    return None


def choose(item: dict, products: list[dict], seed: dict) -> dict:
    result = {
        "product_id": None,
        "score": 0.0,
        "confidence": "none",
        "method": "none",
        "tokens": [],
        "explanation": "No sufficiently specific StatCan product was found.",
    }
    own = tokens(item.get("name") or "", seed.get("aliases"), item.get("brand") or "")
    options = []
    if item.get("category") not in NON_FOOD and item.get("category_confidence") in ["high", "medium"]:
        for product in products:
            if product["category"] != item["category"] or (
                item.get("calc_unit") and product["canonical_unit"] != item["calc_unit"]
            ):
                continue
            if product["display_name"] == "Dry or fresh pasta" and re.search(
                r"chef boyardee|canned|ready|microwave", item.get("name") or "", re.I
            ):
                continue
            target = tokens(product["display_name"], seed.get("aliases"))
            if not target or not target <= own:
                continue
            # Restrictive modifiers must agree; unspecified specific cuts/types aren't interchangeable.
            restricted = {x for x in own | target if x in RESTRICTED or x.startswith("fat")}
            if (own & restricted) != (target & restricted):
                continue
            if (item.get("storage") == "frozen") != ("frozen" in target):
                continue
            if product["display_name"] == "Milk":
                expected = product["unit_quantity"] * 100
                from grocery_pipeline.common.units import SIZE_RE, UNITS

                m = SIZE_RE.search(item.get("name") or "")
                if (
                    not m
                    or UNITS[m[3].lower()][0] != "volume"
                    or abs(float(m[2]) * UNITS[m[3].lower()][1] - expected) > 0.01
                ):
                    continue
            score = 0.9 if own == target else 0.85
            options.append((score, product["product_id"], sorted(target)))
    options.sort(key=lambda p: (-p[0], p[1]))
    if options and (len(options) == 1 or options[0][0] - options[1][0] >= 0.1):
        score, pid, matched = options[0]
        result = {
            "product_id": pid,
            "score": score,
            "confidence": "high" if score >= 0.9 else "low",
            "method": "token_match",
            "tokens": matched,
            "explanation": f"Matched identity tokens: {', '.join(matched)}; category and unit agree; no conflicting qualifiers.",
        }
    elif len(options) > 1:
        result["explanation"] = "Several benchmark products fit; no unambiguous winner."
    if item.get("category") in NON_FOOD:
        result["explanation"] = "This category is excluded from automatic grocery benchmarking."
    for override in sorted(
        seed.get("overrides", []),
        key=lambda rule: 2 if "item_key" in rule else 1 if "source_item_id" in rule else 0,
    ):
        matches = (
            override.get("item_key") == item.get("item_key")
            or override.get("source_item_id") == item.get("source_item_id")
            or (override.get("name") or "").casefold() == (item.get("name") or "").casefold()
        )
        if not matches:
            continue
        pid = override.get("product_id") if override["kind"] == "force_match" else None
        result = {
            "product_id": pid,
            "score": 1.0 if pid else 0.0,
            "confidence": "high" if pid else "none",
            "method": "curated_override",
            "tokens": sorted(own),
            "explanation": override["reason"],
        }
    return result
