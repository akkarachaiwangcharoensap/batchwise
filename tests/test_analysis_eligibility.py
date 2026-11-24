"""Only active, supported grocery categories reaches either shared analysis entry point."""

from datetime import datetime, timezone
import json
import sqlite3

import pytest

from grocery_pipeline.common.db import atomic_json
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.eligibility import active_dates
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import config_for, hybrid
from tests.test_enrichment_item import item_report

pytest_plugins = ["tests.test_enrichment_capture"]


@pytest.mark.parametrize(
    "field,value",
    [
        ("valid_from", "2026-11-20 12:00:01"),
        ("valid_to", "2026-11-20 11:59:59"),
        ("flyer_from", "2026-11-20 12:00:01"),
        ("flyer_to", "2026-11-20 11:59:59"),
        ("flyer_to", None),
        ("valid_from", "invalid"),
        ("valid_to", "2026-02-30"),
    ],
)
def test_analysis_requires_valid_current_offer_and_parent_dates(field, value):
    offer = dict(
        valid_from="2026-11-20 11:00:00",
        valid_to="2026-11-20 13:00:00",
        flyer_from="2026-11-20T06:00:00-05:00",
        flyer_to="2026-11-20T08:00:00-05:00",
    )
    instant = datetime(2026, 11, 20, 12, tzinfo=timezone.utc)
    assert active_dates(offer, instant)
    offer[field] = value
    assert not active_dates(offer, instant)


def test_weekly_inventory_does_not_revive_ended_parent_with_item_dates(source):
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET valid_from='2026-11-19', valid_to='2026-11-22'")
        db.execute("UPDATE flyers SET valid_from='2026-11-12', valid_to='2026-11-20 11:59:59'")
    instant = datetime(2026, 11, 20, 12, tzinfo=timezone.utc)
    assert not weekly.weekly_inventory(source, instant)[1]
    assert not weekly.weekly_inventory(source, instant, item_id=11)[1]


@pytest.mark.parametrize("action", ["start", "restart", "resume"])
@pytest.mark.parametrize("category", sorted(weekly.ANALYSIS_CATEGORIES))
def test_ineligible_item_never_preflights_or_captures(source, tmp_path, monkeypatch, action, category):
    config = config_for(source, tmp_path)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE flyers SET valid_to='2000-01-01'")
        db.execute("UPDATE items SET category=? WHERE id=11", (category,))
    offer = weekly.source_inventory(source, [11])[0]

    def unexpected(*args, **kwargs):
        pytest.fail("Ineligible offer reached analysis runtime")

    monkeypatch.setattr(weekly, "preflight", unexpected)
    monkeypatch.setattr(weekly, "capture", unexpected)
    result = weekly.run_weekly(config, item_id=11, item_key=weekly.identity(offer), action=action)
    assert result["code"] == "inactive_flyer"


def test_scope_respects_saved_ai_category_and_ignores_stale_corrections(source, tmp_path):
    config = config_for(source, tmp_path)
    offer = weekly.source_inventory(source, [11])[0]
    key = weekly.identity(offer)
    entry = dict(
        source_hash=offer["content_hash"],
        price_key=json.dumps([key, offer["price"]]),
        manual={},
        ai={"category": "household"},
    )
    file = config.state / "product-details.json"
    atomic_json(file, {"version": 1, "offers": {key: entry}})
    assert weekly.analysis_exclusion(config, offer) == "unsupported_category"
    entry["source_hash"] = "old source"
    atomic_json(file, {"version": 1, "offers": {key: entry}})
    assert weekly.analysis_exclusion(config, offer) is None
    offer["name"] = "Apple AirTag"
    assert weekly.analysis_exclusion(config, offer) == "unsupported_category"


@pytest.mark.parametrize("stage", ["capture", "ocr", "model"])
def test_worker_rechecks_scope_before_inference_and_saving(source, tmp_path, monkeypatch, stage):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    offer = weekly.source_inventory(source, [11])[0]
    key = weekly.identity(offer)

    def remove_eligibility():
        atomic_json(
            tmp_path / "item-categories.json",
            {
                "version": 1,
                "entries": [{"key": key, "category": "bakery", "updated_at": "2026-11-20T12:00:00Z"}],
            },
        )

    name = {"capture": "capture", "ocr": "ocr", "model": "text_extract"}[stage]
    original = getattr(weekly, name)

    def changed(*args, **kwargs):
        result = original(*args, **kwargs)
        remove_eligibility()
        return result

    monkeypatch.setattr(weekly, name, changed)

    def no_application(*args, **kwargs):
        pytest.fail("Out-of-scope offer reached product application")

    monkeypatch.setattr(weekly, "apply_analysis", no_application)
    result = weekly.run_weekly(config, item_id=11, item_key=key)
    assert result["enrichment_status"] == "done"
    report = item_report(config, 11)
    assert report["items"][0]["status"] == "skipped"
    assert result["progress"]["skipped_count"] == 1
    assert calls.count("llm") == (1 if stage == "model" else 0)
    assert calls.count("ocr") == (0 if stage == "capture" else 1)


def test_weekly_captures_only_supported_active_offers_from_active_flyers(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        # Each flyer initially contains three active Produce products.
        db.execute("UPDATE flyers SET valid_to='2000-01-01' WHERE id=2")
        db.execute("UPDATE flyers SET valid_from='2098-01-01',valid_to='2099-01-01' WHERE id=3")
        db.execute("UPDATE items SET category='household' WHERE id=11")
        db.execute("UPDATE items SET valid_to='2000-01-01' WHERE id=12")
        # A future offer on a future flyer must not enter analysis either.
        db.execute("UPDATE items SET valid_from='2098-01-01',valid_to='2099-01-01' WHERE id=31")
    captured = []
    original = weekly.capture

    def capture(*args, **kwargs):
        captured.extend(item["item_id"] for item in kwargs["selected"])
        return original(*args, **kwargs)

    monkeypatch.setattr(weekly, "capture", capture)
    result = weekly.run_weekly(config_for(source, tmp_path))
    assert result["enrichment_status"] == "done"
    assert result["progress"]["total"] == 1
    assert captured == [13]
    assert calls.count("ocr") == calls.count("llm") == 1


@pytest.mark.parametrize(
    "category,name",
    [
        ("meat", "Chicken breast"),
        ("seafood", "Salmon fillets"),
        ("dairy_eggs", "Cheddar cheese"),
        ("canned_jarred", "Canned beans"),
    ],
)
@pytest.mark.parametrize("individual", [False, True])
def test_added_categories_use_the_shared_capture_ocr_and_model_pipeline(
    source, tmp_path, monkeypatch, category, name, individual
):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET category='household' WHERE id!=11")
        db.execute("UPDATE items SET category=?,name=? WHERE id=11", (category, name))
    offer = weekly.source_inventory(source, [11])[0]
    text = f"{name} 1 kg $2"

    def ocr(*args):
        calls.append("ocr")
        return {"text": text, "pages": [text]}

    def model(*args):
        calls.append("llm")
        return {
            "status": "extracted",
            "fields": {
                "product": name,
                "category": category,
                "quantity_text": "1 kg",
                "price_text": "$2",
                "conditions": [],
            },
        }

    monkeypatch.setattr(weekly, "ocr", ocr)
    monkeypatch.setattr(weekly, "text_extract", model)
    kwargs = {"item_id": 11, "item_key": weekly.identity(offer)} if individual else {}
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config, **kwargs)
    assert result["enrichment_status"] == "done"
    assert result["progress"]["total"] == 1
    assert calls.count("ocr") == calls.count("llm") == 1
    from tests.test_enrichment_weekly import latest

    report = item_report(config, 11) if individual else latest(config)
    assert report["items"][0]["fields"]["category"] == category
    assert report["settings"]["categories"] == sorted(weekly.ANALYSIS_CATEGORIES)
