from pathlib import Path
import hashlib
import json
import zipfile
import pytest
from grocery_pipeline.common.db import readonly, staging, lock
from grocery_pipeline.common.geography import province, geography
from grocery_pipeline.common.units import calc_unit
from grocery_pipeline.statscan.normalize import unit_basis, display_name
from grocery_pipeline.statscan.load import refresh
from grocery_pipeline.statscan.fetch import validate_archive
from grocery_pipeline.statscan.parse import parse
from grocery_pipeline.statscan.validate import validate
from grocery_pipeline.matcher.score import choose, safe_quantity
from grocery_pipeline.matcher.compare import compare
from grocery_pipeline.matcher.persist import rebuild


@pytest.mark.parametrize(
    "label,unit,quantity",
    [
        ("Apples, per kilogram", "per_100g", 10),
        ("Butter, 454 grams", "per_100g", 4.54),
        ("Milk, 2 litres", "per_100ml", 20),
        ("Soup, 100 millilitres", "per_100ml", 1),
        ("Eggs, 1 dozen", "per_each", 12),
        ("Lemons, unit", "per_each", 1),
        ("Tea (20 bags)", "per_each", 20),
        ("Unknown package", None, None),
        ("Coffee, per 100 grams", "per_100g", 1),
    ],
)
def test_units(label, unit, quantity):
    actual = unit_basis(label)
    assert actual[0] == unit
    assert actual[1] == pytest.approx(quantity) if quantity else actual[1] is None


@pytest.mark.parametrize(
    "postal,expected",
    [
        ("K1N7K8", "ON"),
        ("H2X1Y4", "QC"),
        ("V1A1A1", "BC"),
        ("X0A1A1", "NU"),
        ("X1A1A1", "NT"),
        ("X9Z1A1", "CA"),
        ("Y1A1A1", "YT"),
        ("", "CA"),
    ],
)
def test_provinces(postal, expected):
    assert province(postal) == expected


def test_city_not_province():
    assert geography("Whitehorse, Yukon") == ("city", "YT")


@pytest.mark.parametrize(
    "name",
    [
        "Rice 1,5 kg",
        "Rice 400-800 g",
        "Rice 400 g-1 kg",
        "Rice 400 g or 800 g",
        "Yogurt 650/750 g",
        "Butter 750 g/1 kg",
        "From $5 rice 500 g",
    ],
)
def test_unsafe_quantity(name):
    assert safe_quantity({"name": name, "calc_unit_price": 1, "calc_unit": "per_100g"})


def test_golden_precision():
    fixture = json.loads(Path("tests/fixtures/golden.json").read_text())
    seed = json.loads(Path("data/curated/overrides.json").read_text())
    products = []
    for pid, label, category in fixture["products"]:
        unit, qty, _ = unit_basis(label)
        products.append(
            {
                "product_id": pid,
                "display_name": display_name(label),
                "canonical_unit": unit,
                "unit_quantity": qty,
                "category": category,
            }
        )
    predicted = correct = 0
    assert len(fixture["items"]) >= 50
    for name, category, storage, expected in fixture["items"]:
        value, unit, basis = calc_unit({"name": name, "price": 3})
        item = {
            "name": name,
            "category": category,
            "category_confidence": "high",
            "storage": storage,
            "calc_unit": unit,
            "calc_unit_price": value,
            "calc_basis": basis,
        }
        result = choose(item, products, seed)
        assert result["product_id"] == expected, (name, result, expected)
        predicted += result["product_id"] is not None
        correct += result["product_id"] is not None and result["product_id"] == expected
        assert result["explanation"]
    assert predicted >= 20
    assert correct / predicted == 1
    print(
        f"Golden precision={correct / predicted:.1%}; coverage={predicted / len(fixture['items']):.1%}; n={len(fixture['items'])}"
    )


def test_atomic_and_idempotent(config, archive):
    original = archive()
    first = refresh(config, replay=original)
    assert first["inserted"] == 1
    checksum = hashlib.sha256(config.statscan.read_bytes()).hexdigest()
    assert not refresh(config, replay=original)["changed"]
    assert hashlib.sha256(config.statscan.read_bytes()).hexdigest() == checksum
    corrupt = config.raw / "bad.zip"
    corrupt.write_bytes(b"bad")
    with pytest.raises(zipfile.BadZipFile):
        refresh(config, replay=corrupt)
    assert hashlib.sha256(config.statscan.read_bytes()).hexdigest() == checksum
    revised = refresh(config, replay=archive("3.00"))
    assert revised["updated"] == 1
    with readonly(config.statscan) as conn:
        assert conn.execute("select canonical_price from prices").fetchone()[0] == 0.3
        assert conn.execute("select count(*) from ingest_runs").fetchone()[0] == 2
    assert Path(str(config.statscan) + ".previous").exists()


@pytest.mark.parametrize("empty", ["file", "observations"])
def test_empty_monthly_source_is_loaded_despite_cached_download(config, archive, monkeypatch, empty):
    import sqlite3
    from grocery_pipeline.statscan import load
    from grocery_pipeline.statscan.fetch import fetch

    original = archive()
    if empty == "file":
        config.statscan.touch()
    else:
        refresh(config, replay=original)
        with sqlite3.connect(config.statscan) as conn:
            conn.execute("DELETE FROM prices")
    assert not load.source_loaded(config)
    forced = []

    def download(cfg, force=False, replay=None):
        forced.append(force)
        return fetch(cfg, force, original)

    monkeypatch.setattr(load, "fetch", download)
    result = load.refresh(config)
    assert forced == [True]
    assert result["changed"]
    assert load.source_loaded(config)
    with readonly(config.statscan) as conn:
        assert conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0] == 1


def test_regression_and_missing(config, archive):
    refresh(config, replay=archive())
    with pytest.raises(ValueError, match="regressed"):
        refresh(config, replay=archive(month="2026-08"))
    rows, _ = parse(archive(value="", status=".."))
    assert validate(rows, config, None)[1] == 0
    with pytest.raises(ValueError, match="Malformed"):
        validate(parse(archive(value="NaN"))[0], config, None)
    with pytest.raises(ValueError, match="dropped"):
        validate(rows, config, {"rows_read": 100, "latest_month": "2026-09"})


def test_archive_members(config, tmp_path):
    p = tmp_path / "bad.zip"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("../escape.csv", "no")
    with pytest.raises(ValueError, match="members"):
        validate_archive(p)


def test_staging_failure_keeps_old(tmp_path):
    path = tmp_path / "test.db"
    with staging(path) as db:
        db.execute("create table example(n)")
        db.execute("insert into example values(1)")
    with pytest.raises(ValueError):
        with staging(path) as db:
            db.execute("update example set n=2")
            raise ValueError("simulated")
    with readonly(path) as db:
        assert db.execute("select n from example").fetchone()[0] == 1


def test_locks_release_after_error(tmp_path):
    path = tmp_path / "lock"
    with lock(path):
        with pytest.raises(BlockingIOError):
            with lock(path, blocking=False):
                pass
    with lock(path, blocking=False):
        pass


def test_comparison_boundaries(config):
    product = {"display_name": "Apples", "canonical_unit": "per_100g", "source_unit": "kg"}
    match = {"product_id": "21", "explanation": "tokens", "confidence": "high"}
    obs = {
        "comparable": 1,
        "canonical_price": 1,
        "value": 10,
        "geography": "Canada",
        "geography_id": "11",
        "ref_month": "2026-09",
        "status": "",
        "symbol": "",
        "terminated": "",
    }
    for price, status in [
        (0.97, "near_benchmark"),
        (1.03, "near_benchmark"),
        (0.96, "below_benchmark"),
        (1.04, "above_benchmark"),
    ]:
        item = {
            "name": "Apples 1 kg",
            "calc_unit": "per_100g",
            "calc_unit_price": price,
            "effective_from": "2026-11-01",
        }
        assert compare(item, match, product, obs, config)["status"] == status
    obs["canonical_price"] = 0
    assert compare(item, match, product, obs, config)["status"] == "not_comparable"


def test_forced_identity_still_rejects_units(config):
    item = {"name": "apples", "calc_unit": "per_100ml", "calc_unit_price": 1, "source_item_id": "id"}
    p = {"product_id": "21", "display_name": "Apples", "canonical_unit": "per_100g"}
    result = choose(
        item,
        [p],
        {
            "overrides": [
                {"kind": "force_match", "source_item_id": "id", "product_id": "21", "reason": "curated"}
            ]
        },
    )
    assert result["product_id"] == "21"
    assert compare(item, result, p, None, config)["status"] == "not_comparable"


def test_match_build(config, archive):
    import flyer_ingest

    conn = flyer_ingest.connect(str(config.flyer))
    f = {
        "source_flyer_id": "flyer",
        "merchant": "store",
        "source_merchant_id": "m",
        "logo_url": None,
        "name": "flyer",
        "categories": [],
        "valid_from": "2026-11-01 00:00:00",
        "valid_to": "2026-12-01 00:00:00",
        "flyer_url": None,
        "link_source": "constructed",
        "raw_json": "{}",
    }
    fid = flyer_ingest.upsert_flyer(conn, f, 1)
    item = flyer_ingest.build_item({"id": "a", "name": "Apples 1 kg", "price": 2}, f, "", "K1N7K8")
    flyer_ingest.sync_items(conn, fid, [item], 1)
    conn.commit()
    conn.close()
    refresh(config, replay=archive())
    result = rebuild(config)
    assert result["matched"] == 1 and result["comparable"] == 1
    assert not rebuild(config)["changed"]
    with readonly(config.benchmark) as db:
        row = json.loads(
            db.execute("select payload from comparisons where scope_code='DEFAULT'").fetchone()[0]
        )
        assert row["status"] == "below_benchmark" and row["geography"] == "Canada"


def test_quality_flags_never_become_zero(config, archive):
    for status in ["F", "x", "..", "unrecognized"]:
        refresh(config, replay=archive(value="" if status == ".." else "2.50", status=status))
        with readonly(config.statscan) as db:
            row = db.execute("select value,canonical_price,comparable,status from prices").fetchone()
            assert row["canonical_price"] is None
            assert row["comparable"] == 0 and row["status"] == status


def test_conditional_stale_and_dimension_guards(config):
    product = {"display_name": "Apples", "canonical_unit": "per_100g", "source_unit": "kg"}
    match = {"product_id": "21", "explanation": "tokens", "confidence": "high"}
    obs = {
        "comparable": 1,
        "canonical_price": 1,
        "value": 10,
        "geography": "Canada",
        "geography_id": "11",
        "ref_month": "2025-01",
        "status": "E",
        "symbol": "",
        "terminated": "",
    }
    item = {
        "name": "Apples 1 kg",
        "description": "members only, limit 2",
        "calc_unit": "per_100g",
        "calc_unit_price": 0.5,
        "effective_from": "2026-11-01",
    }
    result = compare(item, match, product, obs, config)
    assert result["conditional"] and result["stale"] and "E" in result["quality_flags"]
    assert (
        compare({**item, "calc_unit": "per_100ml"}, match, product, obs, config)["status"] == "not_comparable"
    )


def test_enqueue_single_flight_and_crash_recovery(config, monkeypatch):
    import os
    from types import SimpleNamespace
    from grocery_pipeline import jobs

    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *args, **kwargs: SimpleNamespace(pid=os.getpid()))
    first = jobs.enqueue(config, "matcher")
    assert jobs.enqueue(config, "matcher")["id"] == first["id"]
    monkeypatch.setattr(jobs, "alive", lambda pid: False)
    second = jobs.enqueue(config, "matcher")
    assert second["id"] != first["id"]
    record = json.loads((config.state / "jobs" / f"{first['id']}.json").read_text())
    assert record["status"] == "failed"


def test_http_conditional_304_is_a_noop(config, archive, monkeypatch):
    from grocery_pipeline.statscan import fetch as fetch_module
    from grocery_pipeline.common.db import atomic_json

    refresh(config, replay=archive())
    atomic_json(
        config.state / "statscan-check.json",
        {"source": config.source, "etag": "fixture", "sha256": "fixture"},
    )

    class Response:
        status_code = 304

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class Client:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, *args, **kwargs):
            assert kwargs["headers"]["If-None-Match"] == "fixture"
            return Response()

    monkeypatch.setattr(fetch_module, "session", Client)
    assert fetch_module.fetch(config)["unchanged"]


def test_percentage_identity_is_preserved():
    from grocery_pipeline.matcher.normalize import tokens

    assert tokens("Milk 2% 2 L") != tokens("Milk 3% 2 L")
    assert "fattwo" in tokens("Milk 2% 2 L")


def test_curated_specificity_and_conflicts(config):
    from grocery_pipeline.matcher.persist import seeds

    item = {"name": "Apples 1 kg", "item_key": "specific", "source_item_id": "a"}
    rules = {
        "overrides": [
            {"kind": "force_no_match", "item_key": "specific", "reason": "specific rejection"},
            {"kind": "force_no_match", "source_item_id": "a", "reason": "source rejection"},
            {"kind": "force_match", "name": "Apples 1 kg", "product_id": "21", "reason": "general name"},
        ]
    }
    assert choose(item, [], rules)["explanation"] == "specific rejection"
    assert (
        choose({"name": "Apples 1 kg", "source_item_id": "a"}, [], rules)["explanation"] == "source rejection"
    )
    assert choose({"name": "APPLES 1 KG"}, [], rules)["product_id"] == "21"
    assert choose({"item_key": "other"}, [], rules)["method"] == "none"
    assert choose({}, [], rules)["method"] == "none"
    bad = config.raw / "bad-seed.json"
    bad.parent.mkdir(parents=True, exist_ok=True)
    bad.write_text(
        json.dumps(
            {
                "overrides": [
                    {"kind": "force_match", "name": "apples", "product_id": "unknown", "reason": "test"}
                ]
            }
        )
    )
    from dataclasses import replace

    with pytest.raises(ValueError, match="unknown product"):
        seeds(replace(config, seeds=bad), {"21"})


@pytest.mark.parametrize(
    "name,category,storage,series,pid,excluded",
    [
        ("eGG TaRtS", "dairy_eggs", "fresh", "Eggs", "20", True),
        ("PC® CRANBERRY ALMOND TART, 497 G", "pantry", "shelf_stable", "Almonds", "107", True),
        ("KIM PHAT FROZEN MINI CORN DOGS", "produce", "frozen", "Frozen corn", "53", True),
        ("KIWI, each, or GREEN CABBAGE", "produce", "fresh", "Cabbage", "32", True),
        ("MINI CUCUMBERS | MINI CONCOMBRES", "produce", "fresh", "Cucumber", "37", True),
        ("mini concombres | mini cucumbers", "produce", "fresh", "Cucumber", "37", True),
        (
            "COLLATION AUX POMMES GOGO SQUEEZ | GOGO SQUEEZ APPLE SNACK",
            "produce",
            "fresh",
            "Apples",
            "21",
            True,
        ),
        ("Eggs", "dairy_eggs", "fresh", "Eggs", "20", False),
        ("Almonds", "pantry", "shelf_stable", "Almonds", "107", False),
        ("Frozen corn", "produce", "frozen", "Frozen corn", "53", False),
        ("GREEN CABBAGE", "produce", "fresh", "Cabbage", "32", False),
        ("CUCUMBER", "produce", "fresh", "Cucumber", "37", False),
    ],
)
def test_shipped_overrides_with_and_without_listing_ids(
    config, name, category, storage, series, pid, excluded
):
    seed = json.loads(config.seeds.read_text())
    products = [{"display_name": series, "product_id": pid, "category": category}]
    item = {"name": name, "category": category, "storage": storage, "category_confidence": "high"}
    for ids in [
        {},
        {"source_item_id": "123"},
        {"item_key": "key"},
        {"item_key": "key", "source_item_id": "123"},
    ]:
        decision = choose({**item, **ids}, products, seed)
        assert decision["product_id"] == (None if excluded else pid)
        assert decision["method"] == ("curated_override" if excluded else "token_match")


def test_real_workers_share_one_job_and_publish(config):
    import time
    from tests.setup_fixture import build
    from grocery_pipeline.jobs import enqueue
    from grocery_pipeline.common.db import read_json

    build(config.flyer.parent)
    with lock(__import__("pathlib").Path(str(config.benchmark) + ".lock")):
        first = enqueue(config, "matcher")
        second = enqueue(config, "matcher")
        assert first["id"] == second["id"]
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        result = read_json(config.state / "jobs" / f"{first['id']}.json")
        if result["status"] in ["done", "failed"]:
            break
        time.sleep(0.05)
    assert result["status"] == "done", result


def test_chicken_breast_category_mapping_without_quantity():
    product = {
        "product_id": "8",
        "display_name": "Chicken breasts",
        "category": "meat",
        "canonical_unit": "per_100g",
        "unit_quantity": 10,
    }
    item = {
        "name": "Bone-in, Skin-on Split Chicken Breast",
        "category": "meat",
        "category_confidence": "high",
        "storage": "fresh",
        "calc_unit": None,
        "calc_unit_price": None,
    }
    result = choose(item, [product], {})
    assert result["product_id"] == "8"
    assert result["confidence"] == "low" and result["score"] == 0.85


@pytest.mark.parametrize("post", ["lb", "/lb", "per lb", "lbs"])
def test_per_pound_price_converts_full_offer_price(post):
    from flyer_ingest import derive

    canonical, unit, _ = calc_unit({"price": 4.98, "post_price_text": post})
    assert unit == "per_100g"
    assert canonical * 10 == pytest.approx(4.98 / 0.45359237, abs=0.00001)
    stored = derive({"price": 4.98, "post_price_text": post, "name": "Chicken breasts"})
    assert f"{stored['calc_unit_price'] * 10:.2f}" == "10.98"
    # The inverse price-per-unit conversion multiplies by kg in a pound.
    assert canonical * 10 * 0.453592 == pytest.approx(4.98)


def test_kg_package_and_per_kg_price_agree():
    per_kg = calc_unit({"price": 4.98, "post_price_text": "kg"})[0]
    package = calc_unit({"price": 4.98, "name": "Chicken breasts 1 kg"})[0]
    assert per_kg == package == pytest.approx(0.498)
    assert per_kg * 10 * 0.45359237 == pytest.approx(2.258889999)


def test_potato_series_uses_explicit_offer_basis():
    amount = {
        "category": "produce",
        "category_confidence": "high",
        "storage": "fresh",
        "price": 3.94,
        "calc_unit": "per_100g",
        "calc_unit_price": 0.0869,
        "name": "10 lb bagged russet potatoes",
        "calc_basis": "package size '10 lb'",
    }
    products = [
        {
            "product_id": pid,
            "display_name": name,
            "original_label": f"{name}, {label}",
            "canonical_unit": "per_100g",
            "unit_quantity": units,
            "category": "produce",
        }
        for pid, name, label, units in [
            ("30", "Potatoes", "4.54 kilograms", 45.4),
            ("46", "Potatoes", "per kilogram", 10),
            ("47", "Sweet potatoes", "per kilogram", 10),
            ("50", "Frozen french fried potatoes", "750 grams", 7.5),
        ]
    ]
    bag = choose(amount, products, {})
    assert bag["product_id"] == "30"
    assert bag["package_match"] is True
    assert (
        choose({**amount, "name": "Russet potatoes", "calc_basis": "priced per 1 kg"}, products, {})[
            "product_id"
        ]
        == "46"
    )
    assert choose({**amount, "name": "10 lb or 5 lb russet potatoes"}, products, {})["product_id"] is None
    assert (
        choose({**amount, "name": "5 lb russet potatoes", "calc_basis": "package size '5 lb'"}, products, {})[
            "product_id"
        ]
        is None
    )
    assert choose({**amount, "name": "Sweet potatoes"}, products, {})["product_id"] == "47"
    assert (
        choose({**amount, "name": "Frozen french fried potatoes", "storage": "frozen"}, products, {})[
            "product_id"
        ]
        == "50"
    )
