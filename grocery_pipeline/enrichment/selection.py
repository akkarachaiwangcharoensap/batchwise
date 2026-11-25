"""Bounded, canonical weekly selection; no URLs or file paths from callers."""

from grocery_pipeline.categories import CATEGORIES
from grocery_pipeline.flyer_catalog import validate_flyer_ids


def validate_selection(value):
    if (
        not isinstance(value, dict)
        or set(value) != {"flyerIds", "categories"}
        or not isinstance(value.get("categories"), list)
        or not 1 <= len(value["categories"]) <= len(CATEGORIES)
        or any(
            not isinstance(category, str) or category not in CATEGORIES for category in value["categories"]
        )
    ):
        raise ValueError("Choose at least one stored flyer and one valid category.")
    return dict(
        flyerIds=validate_flyer_ids(value.get("flyerIds")), categories=sorted(set(value["categories"]))
    )
