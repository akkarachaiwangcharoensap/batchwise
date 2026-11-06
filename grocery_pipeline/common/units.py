"""Legacy flyer unit parsing, preserved exactly during extraction."""

from __future__ import annotations

import re

_U = r"fl\.?\s*oz|kg|lbs?|oz|ml|litres?|liters?|l|g"
UNITS = {
    "g": ("mass", 1),
    "kg": ("mass", 1000),
    "lb": ("mass", 453.592),
    "lbs": ("mass", 453.592),
    "oz": ("mass", 28.3495),
    "ml": ("volume", 1),
    "l": ("volume", 1000),
    "litre": ("volume", 1000),
    "litres": ("volume", 1000),
    "liter": ("volume", 1000),
    "liters": ("volume", 1000),
    "floz": ("volume", 29.5735),
}
UNIT_NAME = {"mass": "per_100g", "volume": "per_100ml", "count": "per_each"}
PER_POST_RE = re.compile(rf"^\W*(?:per\s+)?(\d+(?:\.\d+)?)?\s*({_U}|ea|each)\b", re.I)
PER_STORY_RE = re.compile(rf"(?:/|\bper\s+)\s*(\d+(?:\.\d+)?)?\s*({_U}|ea|each)\b", re.I)
SIZE_RE = re.compile(rf"(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*({_U})\b", re.I)
COUNT_RE = re.compile(r"(\d+)\s*(?:pk|packs?|ct|count|pcs?|pieces?)\b", re.I)
MULTI_PRE_RE = re.compile(r"^\W*(\d+)\s*(?:/|for)\W*$", re.I)
MULTI_TEXT_RE = re.compile(r"(\d+)\s*(?:/|for)\s*\$\s*(\d+(?:\.\d+)?)", re.I)


def price_display(price: float | None, pre: str | None, post: str | None, story: str | None) -> str | None:
    """Compose the price the way the flyer's own pieces read, e.g. '2/$5.00', '$3.99 lb'."""
    if price is None:
        return story
    text = f"{pre or ''}${price:.2f}"
    if post:
        text += post if post.startswith("/") else f" {post}"
    return text


def calc_unit(rec: dict) -> tuple[float | None, str | None, str | None]:
    """Normalised unit price: (value, per_100g|per_100ml|per_each, how it was worked out)."""
    price = rec.get("price")
    if price is None:
        return None, None, None
    each, basis_pre = price, ""
    m = MULTI_PRE_RE.match(rec.get("pre_price_text") or "")
    if m and int(m.group(1)) > 0:
        each, basis_pre = price / int(m.group(1)), f"{m.group(1)}-for-price; "
    else:
        m = MULTI_TEXT_RE.search(f"{rec.get('sale_story') or ''} {rec.get('name') or ''}")
        if m and int(m.group(1)) > 1:
            each, basis_pre = float(m.group(2)) / int(m.group(1)), f"{m.group(1)}-for-price; "

    post = (rec.get("post_price_text") or "").strip()
    m = (PER_POST_RE.match(post) if post else None) or PER_STORY_RE.search(rec.get("sale_story") or "")
    if m:
        qty, unit = float(m.group(1) or 1), re.sub(r"[\s.]", "", m.group(2).lower())
        if unit in ("ea", "each"):
            return each, "per_each", basis_pre + "priced each"
        dim, factor = UNITS[unit]
        return each / (qty * factor) * 100, UNIT_NAME[dim], basis_pre + f"priced per {qty:g} {unit}"
    for text in (rec.get("name") or "", rec.get("description") or ""):
        m = SIZE_RE.search(text)
        if m:
            dim, factor = UNITS[re.sub(r"[\s.]", "", m.group(3).lower())]
            amount = int(m.group(1) or 1) * float(m.group(2)) * factor
            if amount > 0:
                return each / amount * 100, UNIT_NAME[dim], basis_pre + f"package size '{m.group(0).strip()}'"
        m = COUNT_RE.search(text)
        if m and int(m.group(1)) > 0:
            return each / int(m.group(1)), "per_each", basis_pre + f"count '{m.group(0).strip()}'"
        if re.search(r"\bdozen\b", text, re.I):
            return each / 12, "per_each", basis_pre + "dozen"
    return None, None, None
