"""Apply explicit user-supplied values without promoting them to flyer evidence."""

from copy import deepcopy
import re

from grocery_pipeline.enrichment.application import AMBIGUOUS, RESTRICTION
from grocery_pipeline.enrichment.extract import fold_text
from grocery_pipeline.prices import valid_price
from grocery_pipeline.product_details import AMOUNT, UNIT, quantity

VERSION = "clarification-precedence-3"
REASON = "Used your explicit clarification instead of the ambiguous flyer/OCR value."


# A correction can contain a price and a different number for its denominator.
# Consume currency before looking for quantities (e.g. "$2.30/100 g").
MONEY_AMOUNT = r"\d{1,6}(?:[.,]\d{1,2})?"
MONEY = re.compile(
    rf"(?<![\d.,$-])(?:\$\s*(?P<prefix>{MONEY_AMOUNT})|(?P<suffix>{MONEY_AMOUNT})\s*\$|"
    r"(?P<cents>\d{1,2})\s*¢)(?!\d|[.,]\d)"
)
SIZE = re.compile(
    rf"(?:(?P<rate>/\s*|\b(?:per|par)\s+)(?P<denominator>(?:{AMOUNT}\s*)?{UNIT})"
    rf"|(?<![\w.,-])(?P<package>{AMOUNT}\s*{UNIT}|dozen))\b",
    re.I,
)
UNIT_WORDS = {
    "pound": "lb",
    "kilogram": "kg",
    "gram": "g",
    "ounce": "oz",
    "litre": "L",
    "liter": "L",
    "millilitre": "mL",
    "milliliter": "mL",
}
SPELLED_UNIT = re.compile(r"\b(" + "|".join(UNIT_WORDS) + r")s?\b", re.I)
UNCERTAIN = re.compile(
    r"\b(?:not|isn't|pas|either|or|ou|maybe|possibly|perhaps|unsure|approximately|about|at least|minimum|up to|between)\b"
    r"|\d\s*(?:to|[-–—])\s*\$?\s*\d|[?~±+<>]",
    re.I,
)
LABEL = re.compile(r"^(name|package size|pricing unit|price):\s*(.*)$", re.I)


def contains(text: str, value: str | None) -> bool:
    if not value:
        return False
    return bool(re.search(r"(?<!\w)" + re.escape(fold_text(value)) + r"(?!\w)", fold_text(text)))


def corrected_quantity(text: str, mode: str | None = None):
    text = SPELLED_UNIT.sub(lambda match: UNIT_WORDS[match[1].lower()], text)
    if UNCERTAIN.search(text) or AMBIGUOUS.search(text):
        return None
    try:
        if mode:
            value = quantity(text, mode)
            return ("per " if mode == "rate" else "") + text, value
        matches = list(SIZE.finditer(text))
        if len(matches) == 1:
            match = matches[0]
            return match[0], quantity(
                match["denominator"] or match["package"], "rate" if match["rate"] else "package"
            )
    except ValueError:
        pass
    return None


def split_correction(text):
    labels = {}
    prose = []
    for line in text.splitlines():
        match = LABEL.fullmatch(line.strip())
        if match:
            label, value = match[1].lower(), match[2].strip()
            if label == "price" and (amount := MONEY.match(value)):
                suffix = re.fullmatch(r"(?:/\s*|(?:per|par)\s+)(.+)", value[amount.end() :].strip(), re.I)
                if suffix:
                    labels.setdefault("pricing unit", []).append(suffix[1])
                    value = amount[0]
            labels.setdefault(label, []).append(value)
        else:
            prose.append(line)
    return labels, "\n".join(prose).strip()


def money_value(match):
    if match["cents"]:
        return int(match["cents"]) / 100
    return float((match["prefix"] or match["suffix"]).replace(",", "."))


def validate_labels(text):
    labels, _ = split_correction(text)
    if (
        any(len(values) > 1 for values in labels.values())
        or {"pricing unit", "package size"} <= labels.keys()
    ):
        raise ValueError("Enter one value per field and choose either a pricing unit or a package size.")
    for label, (value,) in labels.items():
        if label == "name" and not 1 <= len(value) <= 300:
            raise ValueError("Enter a product name of 1–300 characters.")
        if label == "price":
            amount = MONEY.fullmatch(value)
            if not amount or not valid_price(money_value(amount)):
                raise ValueError(
                    "Enter a single price such as ‘Price: $2.30’. Put its pricing unit on a separate line."
                )
        if label in {"pricing unit", "package size"} and not corrected_quantity(
            value, "rate" if label == "pricing unit" else "package"
        ):
            raise ValueError(
                "Enter a single pricing unit such as ‘Pricing unit: lb’ or a size such as ‘Package size: 500 g’."
            )


def resolve(model: dict, reconciled: dict, clarification: dict) -> tuple[dict, dict, dict]:
    """Resolve explicit fields from the user's words, independently of OCR and model formatting."""
    fields, updates, origins = deepcopy(reconciled), {}, {}
    labels, offer = split_correction(clarification.get("text", ""))
    # Accept explicit replacement wording while excluding the rejected value.
    # Keep the full offer for checking purchase conditions.
    asserted = re.split(r"(?:,\s*not\b|\s+instead of\b)", offer, maxsplit=1, flags=re.I)[0]
    asserted = re.sub(r"^not\b[^\n,]+,\s*use\s+", "", asserted, flags=re.I)
    name = None
    if "name" in labels:
        if len(labels["name"]) == 1:
            name = labels["name"][0]
    elif asserted and not UNCERTAIN.search(asserted):
        # Common corrected offer form: "Product name, $2.30 per lb".
        heading = re.match(r"^([^,\n]+),\s*(?=\$|\d|one\b)", asserted, re.I)
        if heading and not re.search(r"[$:;.!?\d]", heading[1]):
            name = heading[1].strip()
        elif contains(asserted, model.get("product")):
            name = model["product"]
    if name and len(name) <= 300:
        fields["product"] = updates["name"] = name
        from flyer_ingest import categorize

        category = categorize(name, "", "", "")
        if (
            category["category_confidence"] in {"high", "medium"}
            and category["category"] == model["category"]
        ):
            fields["category"] = updates["category"] = model["category"]

    sizes = [
        (value, mode)
        for key, mode in (("package size", "package"), ("pricing unit", "rate"))
        for value in labels.get(key, [])
    ]
    size = None
    if len(sizes) == 1:
        size = corrected_quantity(*sizes[0])
    elif not sizes:
        size = corrected_quantity(MONEY.sub(" ", asserted))
    if size:
        fields["quantity_text"], updates["quantity"] = size

    price_text = asserted
    terms = offer
    if "price" in labels:
        price_text = (
            labels["price"][0] if len(labels["price"]) == 1 and MONEY.fullmatch(labels["price"][0]) else ""
        )
        terms = re.sub(r"\b(?:or|ou)\b", "", terms, flags=re.I)
    matches = list(MONEY.finditer(price_text))
    if len(matches) == 1 and not (RESTRICTION.search(terms) or UNCERTAIN.search(price_text)):
        money = matches[0]
        value = money_value(money)
        if valid_price(value):
            fields["price_text"] = money[0]
            updates["price"] = value
    for field in updates:
        origins[{"name": "product", "quantity": "quantity_text", "price": "price_text"}.get(field, field)] = (
            REASON
        )
    return fields, updates, origins


def remaining_issues(issues: list[str], updates: dict) -> list[str]:
    resolved = set()
    for field in updates:
        resolved.update(
            {
                "name": [
                    "product is not copied from OCR evidence.",
                    "Product does not exactly agree with the verified source title.",
                ],
                "category": [
                    "Model category conflicts with the existing high-confidence name rule; human review required.",
                ],
                "quantity": [
                    "quantity_text is not copied from OCR evidence.",
                    "No explicit physical quantity; numeric benchmarking is unavailable.",
                    "Quantity lacks a supported explicit unit or contains ambiguous terms.",
                ],
                "price": [
                    "price_text is not copied from OCR evidence.",
                    "Extracted price does not unambiguously agree with the source price.",
                    "No explicit offer price extracted.",
                ],
            }.get(field, [])
        )
    return [issue for issue in issues if issue not in resolved]


def merge_candidates(
    proposed: dict, reasons: dict, review: list[str], updates: dict
) -> tuple[dict, dict, list[str]]:
    resolved = set()
    if "quantity" in updates:
        resolved.update(
            [
                "Package size or pricing unit needs confirmation.",
                "The flyer did not provide a corroborated package size or pricing unit.",
            ]
        )
    if "price" in updates:
        resolved.update(
            [
                "The current price or its terms need confirmation.",
                "The visible current price could not be confirmed as a single amount.",
                "The basis of the missing price needs confirmation.",
            ]
        )
    if "name" in updates:
        resolved.add("Product identity or category needs review before applying flyer details.")
    if "category" in updates:
        resolved.add("The product category needs independent identity evidence.")
    return (
        {**proposed, **updates},
        {**reasons, **{field: REASON for field in updates}},
        [note for note in review if note not in resolved],
    )
