"""Apply explicit user-supplied values without promoting them to flyer evidence."""

from copy import deepcopy
import re

from grocery_pipeline.enrichment.application import AMBIGUOUS
from grocery_pipeline.enrichment.extract import fold_text, current_review_notes
from grocery_pipeline.prices import valid_price
from grocery_pipeline.product_details import AMOUNT, UNIT, quantity

VERSION = "clarification-precedence-6"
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
PROSE_UNIT = rf"(?:{UNIT}|(?:{'|'.join(UNIT_WORDS)})s?)"
PROSE_SIZE = re.compile(SIZE.pattern.replace(UNIT, PROSE_UNIT), re.I)
UNCERTAIN = re.compile(
    r"\b(?:not|isn't|pas|either|or|ou|maybe|possibly|perhaps|unsure|approximately|about|at least|minimum|up to|between)\b"
    r"|\d\s*(?:to|[-–—])\s*\$?\s*\d|[?~±+<>]",
    re.I,
)
LABEL = re.compile(
    r"^(name|package size|pricing unit|price|reference(?: category)?|benchmark):\s*(.*)$", re.I
)
REFERENCE_STATEMENTS = [
    re.compile(pattern, re.I)
    for pattern in (
        r"(?:the\s+)?(?:reference(?: category)?|benchmark)\s+(?:is|should be)\s+(.+)",
        r"(?:use|match)\s+(.+?)\s+(?:as|for)\s+(?:(?:the|my)\s+)?(?:reference|benchmark)",
        r"compare\s+(?:(?:it|this|this product|this item)\s+)?(?:with|to|against)\s+(.+)",
        r"use\s+(?:(?:the|my)\s+)?(.+?)\s+(?:reference|benchmark)",
    )
]
NON_PRODUCT = re.compile(
    r"^(?:please|check|clarify|compare|reference|benchmark|fix|correct|change|update|use|either|not|maybe|perhaps|ignore|return|respond|"
    r"(?:(?:the|this|a|one)\s+)?(?:package|pack|price|size|quantity|pricing|weight|unit|product|item))\b",
    re.I,
)


def described_product(text: str) -> str | None:
    """Read a product description without treating instructions or numbers as a name."""
    heading = re.split(r"[;\n]|\.(?:\s+|$)", text.strip(), maxsplit=1)[0]
    heading = re.sub(r"^(?:actually|instead)\s*,?\s*", "", heading, flags=re.I)
    heading = re.sub(
        r"^(?:(?:this|it|the (?:correct )?product|the item)\s+(?:is|should be)|"
        r"(?:these|they)\s+are|it's|they're|i\s+(?:mean|meant|am describing))\s+",
        "",
        heading,
        flags=re.I,
    )
    heading = re.sub(
        rf"^(?:(?:a|an|one)\s+)?(?:{AMOUNT}\s*{PROSE_UNIT}\s+)?"
        r"(?:bag|package|pack|carton|bottle|box)\s+of\s+",
        "",
        heading,
        flags=re.I,
    )
    heading = re.sub(r"^(?:a|an)\s+", "", heading, flags=re.I)
    heading = re.split(
        r",|\b(?:costs?|priced(?:\s+at)?|sells?\s+for|selling\s+for)\b", heading, maxsplit=1, flags=re.I
    )[0]
    boundaries = [match.start() for pattern in (MONEY, PROSE_SIZE) if (match := pattern.search(heading))]
    if boundaries:
        heading = heading[: min(boundaries)]
    heading = re.sub(
        r"\s+\b(?:(?:sold\s+)?(?:loose\s+)?(?:at|for)|in(?:\s+(?:a|one))?|"
        r"(?:one|a|single)(?:\s+(?:bag|package|pack|carton))?|is)\s*$",
        "",
        heading,
        flags=re.I,
    ).strip(" ,:.-")
    if (
        not 1 <= len(heading) <= 300
        or not re.search(r"[a-z]{2}", fold_text(heading))
        or NON_PRODUCT.search(heading)
        or UNCERTAIN.search(heading)
        or AMBIGUOUS.search(heading)
        or heading.lower() in {"a", "one", "the", "this", "it", "these", "they"}
    ):
        return None
    return heading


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
            if label in {"reference category", "benchmark"}:
                label = "reference"
            if label == "price" and (amount := MONEY.match(value)):
                suffix = re.fullmatch(r"(?:/\s*|(?:per|par)\s+)(.+)", value[amount.end() :].strip(), re.I)
                if suffix:
                    labels.setdefault("pricing unit", []).append(suffix[1])
                    value = amount[0]
            labels.setdefault(label, []).append(value)
        else:
            # Reference series can contain quantities/prices; keep them out of offer arithmetic.
            clauses = re.split(r"(?<=[.;])\s+|,\s*(?=(?:compare|use|match)\b)", line, flags=re.I)
            for clause in clauses:
                reference = next(
                    (
                        match
                        for pattern in REFERENCE_STATEMENTS
                        if (match := pattern.fullmatch(clause.strip(" \t.;")))
                    ),
                    None,
                )
                if reference:
                    labels.setdefault("reference", []).append(reference[1])
                else:
                    prose.append(clause)
    return labels, "\n".join(prose).strip()


def reference_query(text: str) -> str | None:
    labels, _ = split_correction(text)
    values = labels.get("reference", [])
    if len(values) != 1:
        return None
    target = values[0].strip(" .;“”\"'")
    target = re.sub(r"^(?:(?:the|my)\s+)?(?:Statistics Canada|StatCan)\s+", "", target, flags=re.I)
    return target.strip() or None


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
        if label == "reference" and not 1 <= len(reference_query(text) or "") <= 300:
            raise ValueError("Name one existing reference, such as ‘Reference: Oranges’.")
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
    offer = re.sub(rf"({MONEY_AMOUNT})\s*(?:dollars?|CAD)\b", r"$\1", offer, flags=re.I)
    offer = re.sub(rf"\b(?:sold\s+)?by\s+(?:the\s+)?({PROSE_UNIT})\b", r"per \1", offer, flags=re.I)
    # Accept explicit replacement wording while excluding the rejected value.
    asserted = re.split(r"(?:,\s*not\b|\s+instead of\b)", offer, maxsplit=1, flags=re.I)[0]
    asserted = re.sub(r"^not\b[^\n,]+,\s*use\s+", "", asserted, flags=re.I)
    name = None
    if "name" in labels:
        if len(labels["name"]) == 1:
            name = labels["name"][0]
    elif asserted:
        name = described_product(asserted)
        if not name and not UNCERTAIN.search(asserted) and contains(asserted, model.get("product")):
            name = model["product"]
    if name and len(name) <= 300:
        fields["product"] = updates["name"] = name
        from flyer_ingest import categorize

        category = categorize(name, "", "", "")
        if category["category_confidence"] in {"high", "medium"}:
            fields["category"] = updates["category"] = category["category"]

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
    if "price" in labels:
        price_text = (
            labels["price"][0] if len(labels["price"]) == 1 and MONEY.fullmatch(labels["price"][0]) else ""
        )
    matches = list(MONEY.finditer(price_text))
    if len(matches) == 1 and not (AMBIGUOUS.search(asserted) or UNCERTAIN.search(price_text)):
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
    return current_review_notes([issue for issue in issues if issue not in resolved])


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
                "The current price needs confirmation.",
                "The visible current price could not be confirmed as a single amount.",
                "The basis of the missing price needs confirmation.",
            ]
        )
        resolved.update(note for note in review if note.startswith("Price needs confirmation."))
    if "name" in updates:
        resolved.add("Product identity or category needs review before applying flyer details.")
    if "category" in updates:
        resolved.add("The product category needs independent identity evidence.")
    return (
        {**proposed, **updates},
        {**reasons, **{field: REASON for field in updates}},
        current_review_notes([note for note in review if note not in resolved]),
    )
