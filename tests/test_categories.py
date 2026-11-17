"""Shared corrections use immutable source evidence and atomic worker-owned seeds."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from grocery_pipeline.categories import CategoryConflict, KEY_SQL, update_category
from grocery_pipeline.common.db import readonly
from tests.setup_fixture import build


def fixture(tmp_path):
    build(tmp_path)
    flyer = tmp_path / "flyers.db"
    with readonly(flyer) as db:
        rows = db.execute(
            f"SELECT i.id,{KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id LIMIT 2"
        ).fetchall()
    return flyer, tmp_path / "categories.json", [dict(row) for row in rows]


def test_update_reset_idempotence_and_conflict(tmp_path):
    flyer, seed, rows = fixture(tmp_path)
    request = {**rows[0], "category": "bakery", "expected": None}
    assert update_category(flyer, seed, request)["changed"]
    content = seed.read_bytes()
    assert not update_category(flyer, seed, request)["changed"]
    assert seed.read_bytes() == content
    with pytest.raises(CategoryConflict):
        update_category(flyer, seed, {**request, "category": "meat"})
    with pytest.raises(CategoryConflict):
        update_category(flyer, seed, {**request, "key": "[]"})
    assert update_category(flyer, seed, {**request, "category": None, "expected": "bakery"})["changed"]
    assert json.loads(seed.read_text())["entries"] == []
    history = json.loads(seed.read_text())["history"]
    assert [event["category"] for event in history] == ["bakery", None]
    assert all(event["at"] and event["key"] == request["key"] for event in history)
    with readonly(flyer) as db:
        assert (
            db.execute("SELECT category FROM items WHERE id=?", (request["id"],)).fetchone()[0] == "produce"
        )


def test_concurrent_writes_preserve_both_corrections_and_bad_seed(tmp_path):
    flyer, seed, rows = fixture(tmp_path)
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(
            executor.map(
                lambda row: update_category(flyer, seed, {**row, "category": "bakery", "expected": None}),
                rows,
            )
        )
    assert all(result["saved"] for result in results)
    assert len(json.loads(seed.read_text())["entries"]) == 2
    seed.write_text("broken seed")
    with pytest.raises(ValueError):
        update_category(flyer, seed, {**rows[0], "category": "meat", "expected": "bakery"})
    assert seed.read_text() == "broken seed"


def test_failed_publication_retains_previous_good_seed(tmp_path, monkeypatch):
    flyer, seed, rows = fixture(tmp_path)
    request = {**rows[0], "category": "bakery", "expected": None}
    update_category(flyer, seed, request)
    previous = seed.read_bytes()

    def failed_publish(*_):
        raise OSError("simulated publication failure")

    monkeypatch.setattr("grocery_pipeline.categories.atomic_json", failed_publish)
    with pytest.raises(OSError):
        update_category(flyer, seed, {**request, "category": "meat", "expected": "bakery"})
    assert seed.read_bytes() == previous
