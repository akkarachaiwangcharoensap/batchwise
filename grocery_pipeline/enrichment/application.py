"""Select independently corroborated fields from an exact-offer extraction."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from grocery_pipeline.enrichment.extract import normalize, ocr_for_checks, fold_text
from grocery_pipeline.prices import valid_price
from grocery_pipeline.product_details import AMOUNT, UNIT, quantity

PRICE_AMOUNT = r"\d{1,5}(?:[.,]\d{2})?"
PRICE = re.compile(
    rf"(?<![\d.,])(?:\$\s*(?P<prefix>{PRICE_AMOUNT})|(?P<suffix>{PRICE_AMOUNT})\s*\$|(?P<cents>\d{{1,2}})\s*¢)(?![\d.,])"
)
PRICE_FIELD = re.compile(
    rf"(?:(?:now|maintenant)\s+)?{PRICE.pattern}(?:\s*(?:/|\bper\b|\bpar\b)\s*(?:{AMOUNT}\s*)?{UNIT})?", re.I
)
PHYSICAL = re.compile(rf"(?<![\w.,]){AMOUNT}\s*{UNIT}\b", re.I)
RESTRICTION = re.compile(
    r"\b(?:member(?:ship|s)?|membres?|limit(?:e|ed|s)?|must buy|when you buy|minimum|"
    r"with purchase|à l'achat|achat de|from|starting at|up to|jusqu['’]|économisez|save|"
    r"reg(?:ular)?\.|was|original price|or|ou)\b|\d\s*(?:/|for|pour)\s*\$",
    re.I,
)
AMBIGUOUS = re.compile(rf"\d\s*[x×]\s*\d|\d\s*(?:{UNIT}\b\s*)?[-–—/]\s*\d(?:\s*{UNIT}\b)?", re.I)
RATE = re.compile(r"(?:/\s*|per\s+|par\s+)(.+)", re.I)
VALIDITY = re.compile(r"^\s*(?:valid\s+from|valable\s+du)\s+[\w\s,.–/-]*\b20\d{2}\s*$", re.I)
DISCOUNT = re.compile(
    rf"\s*\$(?P<prior>{PRICE_AMOUNT})\s+you save\s+\$(?P<saved>{PRICE_AMOUNT})\s*\((?P<pct>\d{{1,2}})%\s+off\)\s*",
    re.I,
)


def prices(text: str) -> set[float]:
    return {
        int(m["cents"]) / 100 if m["cents"] else float((m["prefix"] or m["suffix"]).replace(",", "."))
        for m in PRICE.finditer(text)
    }


def quantity_options(text: str) -> set[tuple[str, float]]:
    options = set()
    for match in PHYSICAL.finditer(text):
        try:
            value = quantity(match[0], "package")
        except ValueError:
            continue
        options.add((value["unit"], round(value["divisor"], 8)))
    return options


def without_discount(ocr: str, visible: str, price: float) -> tuple[str, str]:
    """Exclude only an explicit was/savings line supported by the popup and its arithmetic."""
    visible_lines = visible.splitlines()
    allowed = set()
    lines = []
    for line in ocr.splitlines():
        match = DISCOUNT.fullmatch(line)
        if match:
            prior = round(100 * float(match["prior"].replace(",", ".")))
            saved = round(100 * float(match["saved"].replace(",", ".")))
            pct = int(match["pct"])
            rendered = f"{prior}yousave{saved}({pct}%off)"
            if (
                saved > 0
                and prior - saved == round(price * 100)
                and abs((100 * saved / prior) - pct) < 1
                and rendered in {normalize(s) for s in visible_lines}
            ):
                allowed.add(rendered)
                continue
        lines.append(line)
    return "\n".join(lines), "\n".join(line for line in visible_lines if normalize(line) not in allowed)


def fresh_price_evidence(item: dict, evidence: dict) -> bool:
    if evidence.get("conditions_complete") is not True:
        return False
    try:
        captured = datetime.fromisoformat(item["captured_at"].replace("Z", "+00:00"))
        end = datetime.fromisoformat(item["valid_to"].replace("Z", "+00:00"))
        if end.tzinfo is None:
            end = end.replace(tzinfo=timezone.utc)
        current = datetime.now(timezone.utc)
        return current <= end and timedelta(0) <= current - captured <= timedelta(hours=24)
    except (AttributeError, KeyError, TypeError, ValueError):
        return False


def verified_identity(item: dict, fields: dict, ocr: str) -> bool:
    """The exact offer title must agree across source IDs, extraction and image text."""
    evidence = item.get("evidence", {})
    title = evidence.get("title") or ""
    ocr = ocr_for_checks(item, ocr)
    return not (
        evidence.get("source") != "flipp_item_popup"
        or not title
        or not all(
            item.get(key) not in (None, "") and str(evidence.get(key)) == str(item[key])
            for key in ("source_item_id", "source_flyer_id")
        )
        or normalize(title) != normalize(item["name"])
        or normalize(fields.get("product") or "") != normalize(title)
        or not re.search(
            r"(?<!\w)" + r"\s*".join(map(re.escape, fold_text(title).split())) + r"(?!\w)",
            fold_text(ocr),
        )
    )


def candidates(item: dict, fields: dict, ocr: str, *, replace=False) -> tuple[dict, dict, list[str]]:
    """Validate each field independently; a weak category cannot discard verified text."""
    if not verified_identity(item, fields, ocr):
        return {}, {}, ["Product identity or category needs review before applying flyer details."]
    evidence = item["evidence"]
    title = evidence["title"]
    ocr = ocr_for_checks(item, ocr)
    updates, reasons, review = {}, {}, []
    from flyer_ingest import categorize

    category = categorize(title, "", "", "")
    if category["category_confidence"] in {"high", "medium"} and category["category"] == fields["category"]:
        if replace or item.get("category", fields["category"]) != fields["category"]:
            updates["category"] = fields["category"]
            reasons["category"] = "The verified flyer title and product identity support this category."
    elif (
        fields["category"] == "uncategorized"
        or fields["category"] != item.get("category", fields["category"])
        or category["category_confidence"] == "high"
        and category["category"] != fields["category"]
    ):
        review.append("The product category needs independent identity evidence.")
    if replace or title != item["name"]:
        updates["name"] = title
        reasons["name"] = "The verified flyer title agrees with the image."
    description = evidence.get("description")
    if isinstance(description, str) and 0 < len(description.strip()) <= 2000:
        if normalize(description) in normalize(ocr):
            updates["description"] = description.strip()
            reasons["description"] = "The verified flyer description also appears in the image."
        else:
            review.append("The flyer description could not be confirmed in the image.")

    popup = evidence.get("price")
    try:
        popup = float(popup) if type(popup) in (int, float, str) else None
    except ValueError:
        popup = None
    if not valid_price(popup) or (
        item.get("price") is not None and item["price"] != popup and not fresh_price_evidence(item, evidence)
    ):
        return updates, reasons, [*review, "The current price or its terms need confirmation."]

    structured = " ".join(
        str(evidence.get(key) or "")
        for key in (
            "title",
            "description",
            "saleStory",
            "prePriceText",
            "priceText",
            "disclaimerText",
            "flyerDisclaimerText",
        )
    )
    # Do not scan combined dates for ranges. Purchase-language checks cover the
    # whole visible popup, including restrictions omitted by the model.
    visible = str(evidence.get("text") or "")
    ocr, visible = without_discount(ocr, visible, popup)
    purchase_text = "\n".join(
        line
        for part in (structured, visible, ocr)
        for line in part.splitlines()
        if not VALIDITY.fullmatch(line)
    )
    if fields.get("conditions") or RESTRICTION.search(purchase_text):
        return (
            updates,
            reasons,
            [*review, "Check possible purchase conditions before using these prices or quantities."],
        )

    amount_text = fields.get("price_text") or ""
    amounts = prices(ocr)
    price_match = (
        amounts == {popup}
        and bool(PRICE_FIELD.fullmatch(amount_text.strip()))
        and prices(amount_text) == {popup}
    )
    if not price_match:
        return (
            updates,
            reasons,
            [*review, "The visible current price could not be confirmed as a single amount."],
        )
    size = fields.get("quantity_text")
    if size:
        try:
            rate = RATE.fullmatch(size.strip())
            value = quantity(rate[1] if rate else size, "rate" if rate else "package")
            unit = (value["unit"], round(value["divisor"], 8))
            # Rate suffixes come from structured price metadata. A bare
            # physical quantity belongs to a package only when neither
            # evidence source shows an advertised rate.
            suffix = str(evidence.get("priceText") or "").strip()
            suffix_unit = re.search(rf"(?<!\w){UNIT}\b", suffix, re.I)
            if rate:
                if not suffix_unit:
                    raise ValueError
                popup_rate = RATE.fullmatch(suffix)
                popup_value = quantity(popup_rate[1] if popup_rate else suffix, "rate")
                agrees = value == popup_value and normalize(size) in normalize(ocr)
                # Other physical quantities on the same offer could change the basis.
                agrees = agrees and quantity_options(structured) <= {unit} and quantity_options(ocr) <= {unit}
            else:
                recent_ocr = "\n".join(line for line in ocr.splitlines() if PHYSICAL.search(line))
                agrees = (
                    not suffix_unit
                    and not re.search(rf"(?:/\s*|\bper\s+|\bpar\s+)(?:{AMOUNT}\s*)?{UNIT}\b", ocr, re.I)
                    and quantity_options(structured) == {unit}
                    and quantity_options(ocr) == {unit}
                    and not AMBIGUOUS.search(recent_ocr)
                )
            quantity_text = re.sub(r"(?:\bSKU:\s*|#)\d+(?:/\d+)?\b", "", structured, flags=re.I)
            if not agrees or AMBIGUOUS.search(quantity_text):
                raise ValueError
        except (ValueError, TypeError):
            review.append("Package size or pricing unit needs confirmation.")
        else:
            updates["quantity"] = value
            reasons["quantity"] = (
                "One explicit size or pricing unit agrees in the visible offer and verified flyer details."
            )
    else:
        review.append("The flyer did not provide a corroborated package size or pricing unit.")
    if item.get("price") == popup:
        updates["price"] = popup
        reasons["price"] = "The visible offer price agrees with the verified flyer amount."
    else:
        rate_text = str(evidence.get("priceText") or "").strip()
        if ("quantity" not in updates and item.get("price") is not None) or (
            rate_text and ("quantity" not in updates or updates["quantity"]["mode"] != "rate")
        ):
            review.append("The basis of the missing price needs confirmation.")
        else:
            updates["price"] = popup
            reasons["price"] = "The visible offer price agrees with the verified flyer amount."
    return updates, reasons, review
