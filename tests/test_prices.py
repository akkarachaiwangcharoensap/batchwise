"""Shared price corrections cannot alter source rows or overwrite newer edits."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from grocery_pipeline.categories import CategoryConflict
from grocery_pipeline.prices import KEY_SQL, update_price
from grocery_pipeline.common.db import readonly
from tests.setup_fixture import build


def fixture(tmp_path):
    build(tmp_path)
    flyer = tmp_path / "flyers.db"
    with readonly(flyer) as db:
        rows = db.execute(
            f"SELECT i.id,{KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id LIMIT 2"
        ).fetchall()
    return flyer, tmp_path / "prices.json", [dict(row) for row in rows]


def test_price_update_reset_idempotence_conflicts_and_source_preservation(tmp_path):
    flyer, seed, rows = fixture(tmp_path)
    request = {**rows[0], "price": 3.99, "expected": None}
    assert update_price(flyer, seed, request)["changed"]
    previous = seed.read_bytes()
    assert not update_price(flyer, seed, request)["changed"]
    assert seed.read_bytes() == previous
    for patch in [{"price": 2.99}, {"key": "[]"}]:
        with pytest.raises(CategoryConflict):
            update_price(flyer, seed, {**request, **patch})
    assert update_price(flyer, seed, {**request, "price": None, "expected": 3.99})["changed"]
    assert json.loads(seed.read_text())["entries"] == []
    history = json.loads(seed.read_text())["history"]
    assert [event["price"] for event in history] == [3.99, None]
    assert all(event["at"] and event["key"] == request["key"] for event in history)
    with readonly(flyer) as db:
        assert db.execute("SELECT price FROM items WHERE id=?", (request["id"],)).fetchone()[0] == 2


@pytest.mark.parametrize("price", [-1, 0, True, "3.99", 1.001, float("nan"), float("inf"), 100001])
def test_invalid_prices_are_rejected(tmp_path, price):
    flyer, seed, rows = fixture(tmp_path)
    with pytest.raises(ValueError):
        update_price(flyer, seed, {**rows[0], "price": price, "expected": None})
    assert not seed.exists()


def test_concurrency_and_failed_publication_keep_previous_prices(tmp_path, monkeypatch):
    flyer, seed, rows = fixture(tmp_path)
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(
            executor.map(
                lambda row: update_price(flyer, seed, {**row, "price": 3.99, "expected": None}), rows
            )
        )
    assert all(result["saved"] for result in results)
    assert len(json.loads(seed.read_text())["entries"]) == 2
    previous = seed.read_bytes()

    def fail(*_):
        raise OSError("simulated publication failure")

    monkeypatch.setattr("grocery_pipeline.prices.atomic_json", fail)
    with pytest.raises(OSError):
        update_price(flyer, seed, {**rows[0], "price": 4.99, "expected": 3.99})
    assert seed.read_bytes() == previous
    seed.write_text("broken seed")
    with pytest.raises(ValueError):
        update_price(flyer, seed, {**rows[0], "price": 4.99, "expected": 3.99})
    assert seed.read_text() == "broken seed"
