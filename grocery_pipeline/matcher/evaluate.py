"""Evaluate independently labelled decisions; never confuse fixture precision with coverage."""

from __future__ import annotations

import json
from pathlib import Path
from grocery_pipeline.common.units import calc_unit
from grocery_pipeline.statscan.normalize import unit_basis, display_name
from grocery_pipeline.matcher.score import choose


def golden_report(seed: dict, path: Path = Path("tests/fixtures/golden.json")) -> dict | None:
    if not path.exists():
        return None
    fixture = json.loads(path.read_text())
    products = []
    for pid, label, category in fixture["products"]:
        unit, quantity, _ = unit_basis(label)
        products.append(
            {
                "product_id": pid,
                "display_name": display_name(label),
                "canonical_unit": unit,
                "unit_quantity": quantity,
                "category": category,
            }
        )
    predictions = correct = 0
    for name, category, storage, expected in fixture["items"]:
        value, unit, basis = calc_unit({"name": name, "price": 3})
        result = choose(
            {
                "name": name,
                "category": category,
                "category_confidence": "high",
                "storage": storage,
                "calc_unit": unit,
                "calc_unit_price": value,
                "calc_basis": basis,
            },
            products,
            {"aliases": seed.get("aliases", {}), "overrides": []},
        )
        if result["product_id"] != expected:
            raise ValueError(
                f"Golden set regression for {name}: expected {expected}, got {result['product_id']}"
            )
        predictions += result["product_id"] is not None
        correct += result["product_id"] is not None and result["product_id"] == expected
    return {
        "precision": correct / max(predictions, 1),
        "coverage": predictions / max(len(fixture["items"]), 1),
        "size": len(fixture["items"]),
        "predictions": predictions,
    }
