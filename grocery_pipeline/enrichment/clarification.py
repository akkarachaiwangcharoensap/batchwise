"""Apply explicit user-supplied values without promoting them to flyer evidence."""

from copy import deepcopy
import re

from grocery_pipeline.enrichment.application import (
    AMBIGUOUS,
    PRICE_FIELD,
    RATE,
    RESTRICTION,
    prices,
    quantity_options,
)
from grocery_pipeline.enrichment.extract import fold_text
from grocery_pipeline.prices import valid_price
from grocery_pipeline.product_details import quantity

VERSION = "clarification-precedence-1"
REASON = "Used your explicit clarification instead of the ambiguous flyer/OCR value."


def contains(text: str, value: str | None) -> bool:
    if not value:
        return False
    start = r"(?<!\w)" if value[0].isalnum() else ""
    match = re.search(start + re.escape(fold_text(value)) + r"(?!\w)", fold_text(text))
    return bool(match and not re.search(r"\b(?:not|isn't|is not|pas)\s*$", fold_text(text[: match.start()])))


def resolve(model: dict, reconciled: dict, clarification: dict) -> tuple[dict, dict, dict]:
    """Only explicit, unambiguous values may override source-only reconciliation."""
    text = clarification.get("text", "")
    fields, updates, origins = deepcopy(reconciled), {}, {}
    name = model.get("product")
    if contains(text, name) and not re.search(r"\b(?:either|or|ou|maybe|possibly|perhaps)\b", text, re.I):
        fields["product"] = name
        updates["name"] = name
        from flyer_ingest import categorize

        category = categorize(name, "", "", "")
        if (
            category["category_confidence"] in {"high", "medium"}
            and category["category"] == model["category"]
        ):
            fields["category"] = model["category"]
            updates["category"] = model["category"]
    size = model.get("quantity_text")
    if contains(text, size) and not AMBIGUOUS.search(text):
        try:
            rate = RATE.fullmatch(size.strip())
            value = quantity(rate[1] if rate else size, "rate" if rate else "package")
            options = quantity_options(text)
            expected = {(value["unit"], round(value["divisor"], 8))}
            if options == expected or rate and options <= expected:
                fields["quantity_text"] = size
                updates["quantity"] = value
        except (TypeError, ValueError):
            pass
    price = model.get("price_text")
    if contains(text, price) and PRICE_FIELD.fullmatch(price.strip()) and not RESTRICTION.search(text):
        amounts = prices(price)
        price_context = re.sub(r"(?<=\d)[.,](?!\d)", " ", text)
        if len(amounts) == 1 and prices(price_context) == amounts and valid_price(next(iter(amounts))):
            fields["price_text"] = price
            updates["price"] = next(iter(amounts))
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
