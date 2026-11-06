"""Extract explicit StatCan price bases; never guess quantity or density."""

from __future__ import annotations

import re
from grocery_pipeline.common.units import UNITS

UNIT_RE = re.compile(
    r"(?:per\s+)?(?:(\d+(?:\.\d+)?)\s+)?(kilograms?|grams?|millilitres?|litres?|kg|g|ml|l|dozen|unit|each|bags?)\b",
    re.I,
)
ALIASES = {
    "kilogram": "kg",
    "kilograms": "kg",
    "gram": "g",
    "grams": "g",
    "millilitre": "ml",
    "millilitres": "ml",
    "litres": "l",
    "litre": "l",
}


def unit_basis(label: str) -> tuple[str | None, float | None, str | None]:
    # Unit terms must occur after the identity, normally a comma or parentheses.
    tail = label.split(",", 1)[1] if "," in label else (label[label.index("(") :] if "(" in label else "")
    m = UNIT_RE.search(tail)
    if not m:
        return None, None, None
    qty, unit = float(m[1] or 1), m[2].lower()
    unit = ALIASES.get(unit, unit)
    if qty <= 0:
        return None, None, None
    if unit in ["dozen", "unit", "each", "bag", "bags"]:
        return "per_each", qty * (12 if unit == "dozen" else 1), unit
    dimension, factor = UNITS[unit]
    return ("per_100g" if dimension == "mass" else "per_100ml"), qty * factor / 100, unit


def display_name(label: str) -> str:
    return re.sub(r"\s*\([^)]*\)", "", label.split(",", 1)[0]).strip()
