"""Unit- and date-aware comparison with explicit no-comparison reasons."""

from __future__ import annotations

from datetime import datetime, timezone
import re
from grocery_pipeline.common.config import Config
from grocery_pipeline.matcher.score import safe_quantity, CONDITIONAL


def compare(item: dict, match: dict, product: dict | None, observation: dict | None, config: Config) -> dict:
    result = {
        **match,
        "product_name": product["display_name"] if product else None,
        "unit": item.get("calc_unit"),
        "flyer_price": item.get("calc_unit_price"),
        "basis": item.get("calc_basis"),
        "benchmark_price": None,
        "source_price": None,
        "source_unit": product.get("source_unit") if product else None,
        "unit_quantity": product.get("unit_quantity") if product else None,
        "match_kind": "exact"
        if match.get("method") == "token_match" and match.get("score", 0) >= 0.9
        else "approximate",
        "geography": None,
        "geography_id": None,
        "reference_month": None,
        "difference": None,
        "percent_difference": None,
        "status": "no_benchmark",
        "reason": match["explanation"],
        "conditional": False,
        "stale": False,
        "quality_flags": [],
    }
    if not product:
        return result
    result["status"] = "not_comparable"
    problem = safe_quantity(item)
    if problem:
        result["flyer_price"] = None
        result["reason"] = problem
        return result
    if product["canonical_unit"] != item.get("calc_unit"):
        result["flyer_price"] = None
        result["reason"] = "Flyer and benchmark use incompatible units."
        return result
    if not observation or not observation["comparable"] or not observation["canonical_price"]:
        result["reason"] = "No usable price exists for the selected month and geography."
        return result
    flags = [observation[k] for k in ["status", "symbol", "terminated"] if observation[k]]
    result.update(
        benchmark_price=observation["canonical_price"],
        source_price=observation["value"],
        source_unit=product["source_unit"],
        geography=observation["geography"],
        geography_id=observation["geography_id"],
        reference_month=observation["ref_month"],
        quality_flags=flags,
    )
    reference = datetime.strptime(observation["ref_month"], "%Y-%m").replace(tzinfo=timezone.utc)
    flyer_date = (
        datetime.fromisoformat(item["effective_from"].replace("Z", "+00:00")).replace(tzinfo=timezone.utc)
        if item.get("effective_from")
        else datetime.now(timezone.utc)
    )
    result["stale"] = (flyer_date - reference).days > config.max_age
    text = " ".join(
        str(item.get(k) or "")
        for k in ["name", "description", "pre_price_text", "post_price_text", "sale_story"]
    )
    result["conditional"] = bool(
        CONDITIONAL.search(text) or re.search(r"\d+\s*(/|for)", item.get("pre_price_text") or "")
    )
    difference = item["calc_unit_price"] - observation["canonical_price"]
    percent = difference / observation["canonical_price"] * 100
    result.update(
        difference=difference,
        percent_difference=percent,
        status="near_benchmark"
        if abs(percent) <= config.near + 1e-9
        else ("below_benchmark" if percent < 0 else "above_benchmark"),
        reason="Calculated from the explicit flyer unit price and the selected StatCan observation.",
    )
    return result
