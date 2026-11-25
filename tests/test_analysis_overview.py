"""The UI summary must select exactly the worker's inputs without writing data."""

import json
import sqlite3

from grocery_pipeline.common.db import atomic_json
from grocery_pipeline.enrichment.overview import overview
from grocery_pipeline.enrichment.weekly import analysis_exclusion, weekly_inventory
from tests.test_enrichment_weekly import config_for

pytest_plugins = ["tests.test_enrichment_capture"]


def test_overview_matches_worker_counts_and_is_read_only(source, tmp_path):
    config = config_for(source, tmp_path)
    with sqlite3.connect(source) as db:
        db.execute("ALTER TABLE merchants ADD COLUMN logo_url TEXT")
        db.execute("UPDATE merchants SET logo_url='https://example.test/logo.png'")
        db.execute("UPDATE flyers SET valid_from='1999-01-01',valid_to='2000-01-01' WHERE id=2")
        db.execute("UPDATE flyers SET valid_from='2098-01-01',valid_to='2099-01-01' WHERE id=3")
        db.execute("UPDATE items SET category='household' WHERE id=11")
        db.execute("UPDATE items SET item_url='https://example.test' WHERE id=12")
    before = source.read_bytes()
    value = overview(config)
    _, inventory = weekly_inventory(source)
    worker = [item for item in inventory if not analysis_exclusion(config, item)]
    assert value["eligible"] == len(worker) == 1
    assert value["stored"] == 9
    assert value["excluded"] == dict(expired=3, upcoming=3, undated=0, unsupported_category=1, non_product=1)
    assert value["flyers"] == 1
    assert value["stores"][0]["logoUrl"] == "https://example.test/logo.png"
    assert source.read_bytes() == before
    assert not config.state.exists()


def test_overview_only_exposes_public_result_metadata_and_safe_latest_pointer(source, tmp_path):
    config = config_for(source, tmp_path)
    with sqlite3.connect(source) as db:
        db.execute("ALTER TABLE merchants ADD COLUMN logo_url TEXT")
    root = config.state / "enrichment"
    snapshot = "a" * 64
    atomic_json(root / "latest.json", dict(snapshot=snapshot))
    atomic_json(
        root / snapshot / "report.json",
        dict(
            week="2026-11-19",
            progress=dict(completed=1, snapshot="PRIVATE", current_item={"path": "PRIVATE"}),
            skipped=[dict(item_id=12, name="Skipped offer", merchant="Fixture Store")],
        ),
    )
    atomic_json(
        root / snapshot / "items" / ("b" * 64 + ".json"),
        dict(
            item_id=11,
            name="Apples",
            merchant="Fixture Store",
            status="checks_passed",
            category="produce",
            ocr={"text": "PRIVATE"},
            runtime={"path": "PRIVATE"},
        ),
    )
    value = overview(config)
    assert len(value["results"]) == 2
    assert value["results"][0]["status"] == "checks_passed"
    assert value["results"][1]["status"] == "skipped"
    assert "PRIVATE" not in json.dumps(value)
    assert value["resultProgress"] == dict(completed=1)
    atomic_json(root / "latest.json", dict(snapshot="../../private"))
    assert overview(config)["results"] == []


def test_missing_database_has_a_useful_empty_overview(config):
    value = overview(config)
    assert value["eligible"] == value["stored"] == value["flyers"] == 0
    assert not config.flyer.exists()
    assert not config.state.exists()


def test_latest_fetch_defaults_and_category_counts_use_retained_source_metadata(source, tmp_path):
    config = config_for(source, tmp_path)
    with sqlite3.connect(source) as db:
        db.executescript("""
            ALTER TABLE merchants ADD COLUMN logo_url TEXT;
            ALTER TABLE flyers ADD COLUMN name TEXT;
            ALTER TABLE flyers ADD COLUMN last_seen_run_id INTEGER;
            CREATE TABLE fetch_runs(id INTEGER PRIMARY KEY, flyers_fetched INTEGER);
            INSERT INTO fetch_runs VALUES(1,2),(2,1),(3,0);
            UPDATE flyers SET name='Weekly offers', last_seen_run_id=1;
            UPDATE flyers SET last_seen_run_id=2 WHERE id=2;
            UPDATE items SET category='pantry' WHERE id=21;
        """)
    value = overview(config)
    assert value["latestFetch"] == "2"
    assert [flyer["id"] for flyer in value["selectableFlyers"] if flyer["recent"]] == ["2"]
    recent = next(flyer for flyer in value["selectableFlyers"] if flyer["recent"])
    assert recent["name"] == "Weekly offers"
    assert recent["offersByCategory"] == {"pantry": 1, "produce": 2}
    assert recent["validFrom"] and recent["validTo"]
