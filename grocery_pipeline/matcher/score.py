"""Precision-first identities and hard disqualifications; overrides cannot bypass units."""

from __future__ import annotations

import re
from grocery_pipeline.matcher.normalize import tokens
from grocery_pipeline.common.units import SIZE_RE, UNITS, UNIT_NAME
from grocery_pipeline.common.identity import product_identity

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
    if UNSAFE.search(re.sub(r"(?:\bSKU:\s*|#)\d+(?:/\d+)?\b", "", text, flags=re.I)):
        return "The offer has an ambiguous quantity, range or alternative product."
    if item.get("calc_unit_price") is None or not item.get("calc_unit"):
        return "No explicit comparable weight, volume or count was found."
    if item["calc_unit_price"] <= 0:
        return "The calculated unit price is not positive."
    return None


def eligible_products(item: dict, products: list[dict], seed: dict) -> list[tuple]:
    if product_identity(item.get("name"), item.get("brand")):
        return []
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
            # Plain whole/white mushrooms fit the generic mushroom series.
            # These words remain restrictive for milk, rice, bread and meat.
            if target == {"mushroom"}:
                restricted -= {"whole", "white"}
            if (own & restricted) != (target & restricted):
                continue
            if (item.get("storage") == "frozen") != ("frozen" in target):
                continue
            if product["display_name"] == "Milk":
                expected = product["unit_quantity"] * 100
                m = SIZE_RE.search(item.get("name") or "")
                if (
                    not m
                    or UNITS[m[3].lower()][0] != "volume"
                    or abs(float(m[2]) * UNITS[m[3].lower()][1] - expected) > 0.01
                ):
                    continue
            score = 0.9 if own == target else 0.85
            options.append((score, product, sorted(target)))
    return sorted(options, key=lambda option: (-option[0], option[1]["product_id"]))


def package_series(item: dict, options: list[tuple]) -> tuple | None:
    """Resolve same-family series with one explicit nominal size or price basis."""
    if safe_quantity(item) or len({o[1]["display_name"] for o in options}) != 1:
        return None
    basis = item.get("calc_basis") or ""
    size = re.fullmatch(r"package size '([^']+)'|priced per (.+)", basis)
    if not size:
        return None
    match = SIZE_RE.fullmatch(size[1] or size[2])
    if not match or match[1]:
        return None
    unit = re.sub(r"[\s.]", "", match[3].lower())
    dimension, factor = UNITS[unit]
    if UNIT_NAME[dimension] != item["calc_unit"]:
        return None
    amount = float(match[2]) * factor / 100
    if amount <= 0:
        return None
    if size[1]:
        # A legacy calculation records the first size. Do not use it to break
        # ties if the name or description offers multiple sizes.
        amounts = {
            (m[1], m[2], m[3].casefold())
            for field in ("name", "description")
            for m in SIZE_RE.finditer(item.get(field) or "")
        }
        if amounts != {(None, match[2], match[3].casefold())}:
            return None
    matches = [
        option
        for option in options
        if option[1].get("original_label")
        and bool(re.search(r",\s*per\b", option[1]["original_label"], re.I)) == bool(size[2])
        and abs(float(option[1].get("unit_quantity") or 0) - amount) <= 0.05
    ]
    return matches[0] if len(matches) == 1 else None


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
    options = eligible_products(item, products, seed)
    based_on_size = package_series(item, options) if options else None
    if based_on_size:
        options = [based_on_size]
    if options and (len(options) == 1 or options[0][0] - options[1][0] >= 0.1):
        score, product, matched = options[0]
        result = {
            "product_id": product["product_id"],
            "score": score,
            "confidence": "high" if score >= 0.9 else "low",
            "method": "token_match",
            "tokens": matched,
            "explanation": f"Matched identity tokens: {', '.join(matched)}; category and unit agree; no conflicting qualifiers.",
        }
        if based_on_size:
            result["package_match"] = True
            result["explanation"] += f" {item['calc_basis'].capitalize()} fits {product['original_label']}."
    elif len(options) > 1:
        result["explanation"] = "Several benchmark products fit; no unambiguous winner."
    if item.get("category") in NON_FOOD:
        result["explanation"] = "This category is excluded from automatic grocery benchmarking."
    for override in sorted(
        seed.get("overrides", []),
        key=lambda rule: 2 if "item_key" in rule else 1 if "source_item_id" in rule else 0,
    ):
        matches = (
            (item.get("item_key") is not None and item["item_key"] == override.get("item_key"))
            or (
                item.get("source_item_id") is not None
                and item["source_item_id"] == override.get("source_item_id")
            )
            or (
                bool(override.get("name"))
                and override["name"].casefold() == (item.get("name") or "").casefold()
            )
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
    if product_identity(item.get("name"), item.get("brand")):
        return {
            **result,
            "product_id": None,
            "score": 0.0,
            "confidence": "none",
            "method": "identity_exclusion",
            "tokens": [],
            "explanation": "This product is an electronic device or accessory, not a grocery product.",
        }
    return result
