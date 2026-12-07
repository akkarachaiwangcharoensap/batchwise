"""Reported real identities and the explicit/background application boundary."""

from copy import deepcopy
import json
import sqlite3

import pytest

from flyer_ingest import categorize
from grocery_pipeline.categories import update_category
from grocery_pipeline.common.db import read_json
from grocery_pipeline.enrichment.application import candidates
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.history import identity
from grocery_pipeline.matcher.score import choose
from grocery_pipeline.prices import update_price
from grocery_pipeline.product_details import apply_analysis, edit, replacement_start, storage, seed_superseded
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import hybrid, latest
from tests.test_product_details import build_offer, model, verified_offer


@pytest.mark.parametrize(
    "name",
    [
        "AIRTAG APPLE 2E GÉNÉRATION, PQT DE 4",
        "Apple AirTag 4 pack",
        "Apple iPhone",
        "Apple Watch",
        "Apple iPad",
        "Apple AirPods",
        "Smart watch",
        "Smartwatches",
        "Garmin Cirqa smart band fitness tracker",
    ],
)
def test_electronics_win_over_brand_keyword_even_with_stale_produce_category(name):
    assert categorize(name, "", "", "")["category"] == "general_merchandise"
    result = choose(
        {
            "name": name,
            "category": "produce",
            "category_confidence": "high",
            "calc_unit": "per_100g",
            "calc_unit_price": 99,
            "storage": "fresh",
        },
        [{"product_id": "21", "display_name": "Apples", "category": "produce", "canonical_unit": "per_100g"}],
        {},
    )
    assert result["product_id"] is None and result["method"] == "identity_exclusion"


@pytest.mark.parametrize(
    "name,expected",
    [
        ("227 g whole white mushrooms", "38"),
        ("White mushrooms 227 g", "38"),
        ("Mushrooms 227 g", "38"),
        ("Organic white mushrooms 227 g", None),
        ("Frozen mushrooms 227 g", None),
        ("Stuffed white mushrooms 227 g", None),
        ("Mushroom sauce 227 g", None),
    ],
)
def test_mushroom_qualifier_exception_is_narrow(name, expected):
    result = choose(
        {
            "name": name,
            "category": "produce",
            "category_confidence": "high",
            "calc_unit": "per_100g",
            "calc_unit_price": 1.44 / 2.27,
            "storage": "fresh",
        },
        [
            {
                "product_id": "38",
                "display_name": "Mushrooms",
                "category": "produce",
                "canonical_unit": "per_100g",
            }
        ],
        {},
    )
    assert result["product_id"] == expected


def test_single_mushroom_series_records_nominal_size_evidence_without_inflating_confidence():
    product = {
        "product_id": "38",
        "display_name": "Mushrooms",
        "original_label": "Mushrooms, 227 grams",
        "category": "produce",
        "canonical_unit": "per_100g",
        "unit_quantity": 2.27,
    }
    item = {
        "name": "227 g whole white mushrooms",
        "category": "produce",
        "category_confidence": "high",
        "calc_unit": "per_100g",
        "calc_unit_price": 0.6344,
        "calc_basis": "package size '227 g'",
        "storage": "fresh",
    }
    result = choose(item, [product], {})
    assert result["product_id"] == "38" and result["package_match"] is True
    assert result["confidence"] == "low"
    other_size = {**item, "name": "454 g whole white mushrooms", "calc_basis": "package size '454 g'"}
    assert not choose(other_size, [product], {}).get("package_match")


def test_an_uncertain_category_does_not_discard_independently_verified_product_fields():
    fields = {**model(), "category": "personal_care"}
    updates, reasons, review = candidates(verified_offer(), fields, "Apples\n115 g\n$4.99", replace=True)
    assert {"name", "description", "quantity", "price"} <= updates.keys()
    assert "category" not in updates and review == [
        "The product category needs independent identity evidence."
    ]
    assert reasons.keys() == updates.keys()


def test_electronic_category_requires_agreement_from_model_and_original_evidence():
    offer = verified_offer()
    offer.update(name="Apple AirTag", category="produce")
    offer["evidence"]["title"] = offer["name"]
    fields = {**model(), "product": offer["name"], "category": "general_merchandise"}
    updates, _, _ = candidates(offer, fields, "Apple AirTag\n115 g\n$4.99")
    assert updates["category"] == "general_merchandise"
    fields["category"] = "produce"
    assert "category" not in candidates(offer, fields, "Apple AirTag\n115 g\n$4.99")[0]


def test_model_selection_prefers_installed_small_text_model_and_allows_explicit_choice(tmp_path, monkeypatch):
    monkeypatch.delenv("ENRICHMENT_TEXT_MODEL", raising=False)
    assert weekly.text_model(tmp_path) == "smol500m"
    (tmp_path / weekly.assets_for("qwen2b")[1][0]).touch()
    assert weekly.text_model(tmp_path) == "qwen2b"
    monkeypatch.setenv("ENRICHMENT_TEXT_MODEL", "smol500m")
    assert weekly.text_model(tmp_path) == "smol500m"
    monkeypatch.setenv("ENRICHMENT_TEXT_MODEL", "unknown")
    with pytest.raises(ValueError, match="ENRICHMENT_TEXT_MODEL"):
        weekly.text_model(tmp_path)


def test_weekly_and_single_offer_run_the_same_reference_and_application_stages(config, monkeypatch, tmp_path):
    build_offer(config)
    with sqlite3.connect(config.flyer) as db:
        db.execute("UPDATE flyers SET valid_to='2099-01-01'")
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    monkeypatch.setattr(weekly, "ocr", lambda *args: {"text": "Apples\n115 g\n$4.99"})
    monkeypatch.setattr(weekly, "text_extract", lambda *args: {"status": "extracted", "fields": model()})
    monkeypatch.setattr(weekly, "shortlist", lambda *args: ("Apples", ["Apples"], {"display_name": "Apples"}))
    checks = []

    def classify(*args):
        checks.append("reference")
        return {"status": "confirmed", "family": "Apples"}

    monkeypatch.setattr(weekly, "classify_reference", classify)
    monkeypatch.setattr(weekly, "resolve_reference", lambda *args: (None, None))
    weekly.run_weekly(config)
    record = latest(config)["items"][0]
    assert record["application"]["changes"]
    assert record["reference_classification"]["status"] == "confirmed"
    offer = weekly.source_inventory(config.flyer, [1])[0]
    weekly.run_weekly(config, action="restart", item_id=1, item_key=identity(offer))
    assert checks == ["reference", "reference"]


def test_explicit_reanalysis_replaces_supported_manual_fields_but_preserves_later_edits(
    config, monkeypatch, tmp_path
):
    source = build_offer(config)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    monkeypatch.setenv("PIPELINE_STATE_DIR", str(config.state))
    edit(
        config,
        {
            **source,
            "action": "edit",
            "revision": "",
            "fields": {"name": "Wrong title", "quantity": {"text": "1 kg", "mode": "package"}},
        },
    )
    update_price(
        config.flyer,
        tmp_path / "prices.json",
        {"id": 1, "key": source["price_key"], "price": 8, "expected": None},
    )
    update_category(
        config.flyer,
        tmp_path / "categories.json",
        {"id": 1, "key": source["key"], "category": "bakery", "expected": None},
    )
    offer = weekly.source_inventory(config.flyer, [1])[0]
    offer["evidence"] = verified_offer()["evidence"]
    values, reasons, _ = candidates(offer, model(), "Apples\n115 g\n$4.99", replace=True)
    result = {"extracted_at": "2026-11-20T15:00:00Z", "fields": model()}
    before = config.flyer.read_bytes()
    start = replacement_start(config, 1)
    kept = apply_analysis(config, offer, result, values, reasons)
    assert kept["review"] and not kept["changes"]
    applied = apply_analysis(config, offer, result, values, reasons, replacement=start)
    assert {event["field"] for event in applied["changes"]} >= {"name", "quantity", "price", "category"}
    entry = read_json(storage(config))["offers"][source["key"]]
    assert entry["manual"] == {} and entry["ai"]["price"] == 4.99
    assert set(entry["replaced"]) == {"price", "category"}
    assert config.flyer.read_bytes() == before
    next_start = replacement_start(config, 1)
    edit(
        config,
        {
            **source,
            "action": "edit",
            "revision": entry["revision"],
            "fields": {"description": "Newer manual edit"},
        },
    )
    changed = deepcopy(read_json(storage(config)))
    outcome = apply_analysis(config, offer, result, values, reasons, replacement=next_start)
    assert not outcome["changes"] and "after analysis started" in outcome["review"][0]
    assert read_json(storage(config)) == changed
    # A later manual category or price selection remains a new correction.
    assert json.loads((tmp_path / "categories.json").read_text())["entries"][0]["category"] == "bakery"
    assert seed_superseded(
        config, "category", entry["replaced"]["category"], source["key"], source["source_hash"]
    )
    assert update_category(
        config.flyer,
        tmp_path / "categories.json",
        {"id": 1, "key": source["key"], "category": "bakery", "expected": "bakery"},
    )["changed"]
    assert update_price(
        config.flyer,
        tmp_path / "prices.json",
        {"id": 1, "key": source["price_key"], "price": 8, "expected": 8},
    )["changed"]
    current_category = read_json(tmp_path / "categories.json")["entries"][0]
    assert not seed_superseded(config, "category", current_category, source["key"], source["source_hash"])
    assert read_json(tmp_path / "prices.json")["history"][-1]["before"] == 4.99
