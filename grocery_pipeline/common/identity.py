"""Specific identities that take precedence over overlapping grocery words."""

import json
from pathlib import Path
import re

IDENTITIES = json.loads(
    (Path(__file__).resolve().parents[2] / "data/curated/product-identities.json").read_text()
)
RULES = [
    {**rule, "regex": re.compile(rule["pattern"], re.I)}
    for rule in IDENTITIES
]


def product_identity(name: str, brand: str = "") -> dict | None:
    for rule in RULES:
        if match := rule["regex"].search(f"{name or ''} {brand or ''}"):
            return {"category": rule["category"], "rule": match[0], "reason": rule["reason"]}
    return None
