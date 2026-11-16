"""A source deletion previews and removes its derived data under writer locks."""

from dataclasses import replace
import json
from pathlib import Path
import sqlite3

import pytest

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, readonly
from grocery_pipeline.matcher.cascade import remove_source
from tests.setup_fixture import build
from tests.test_data_management import add_import


@pytest.fixture
def config(tmp_path):
    build(tmp_path)
    return replace(
        Config.env(),
        flyer=tmp_path / "flyers.db",
        statscan=tmp_path / "statscan.db",
        benchmark=tmp_path / "benchmark.db",
        state=tmp_path / "state",
    )


def test_flyer_cascade_preserves_newer_offers_and_their_comparisons(config):
    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(2,'2026-11-13','2026-11-13','ok')"
        )
        conn.execute("UPDATE items SET last_seen_run_id=2 WHERE id=2")
        conn.execute("UPDATE flyers SET last_seen_run_id=2")
    before = config.flyer.read_bytes(), config.benchmark.read_bytes(), config.statscan.read_bytes()
    plan = remove_source(config, "flyers", [1])
    assert (config.flyer.read_bytes(), config.benchmark.read_bytes(), config.statscan.read_bytes()) == before
    assert plan["dependencies"]["items"] == plan["items"] > 0
    assert plan["dependencies"]["comparisons"] > plan["items"]
    result = remove_source(config, "flyers", [1], plan["fingerprint"])
    assert result["removed"] and result["compacted"]
    with readonly(config.benchmark) as conn:
        assert [row[0] for row in conn.execute("SELECT flyer_item_id FROM matches")] == [2]
        assert {row[0] for row in conn.execute("SELECT flyer_item_id FROM comparisons")} == {2}
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
        assert conn.execute("PRAGMA freelist_count").fetchone()[0] == 0
    with readonly(config.flyer) as conn:
        assert [row[0] for row in conn.execute("SELECT id FROM items")] == [2]
    assert config.statscan.read_bytes() == before[2]
    assert len(list((config.state / "cleanup-backups").glob("*.db"))) == 2


@pytest.mark.parametrize("dataset", ["flyers", "statscan"])
def test_clear_source_cascades_all_comparisons_and_hides_build_entries(config, dataset):
    other = config.statscan if dataset == "flyers" else config.flyer
    before = other.read_bytes()
    plan = remove_source(config, dataset, None)
    assert plan["dependencies"]["entries"] > 0
    remove_source(config, dataset, None, plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        for table in ("matches", "comparisons", "archived_matches"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        assert not conn.execute("SELECT 1 FROM build_runs WHERE removed_at IS NULL").fetchone()
        assert conn.execute("PRAGMA freelist_count").fetchone()[0] == 0
    assert other.read_bytes() == before


def test_monthly_cascade_keeps_comparisons_using_observations_from_newer_import(config):
    newer, _ = add_import(config)
    with readonly(config.statscan) as conn:
        price = dict(conn.execute("SELECT * FROM prices WHERE ingest_run_id=?", (newer,)).fetchone())
    # Restrict one item's cached comparisons to the retained observation.
    with sqlite3.connect(config.benchmark) as conn:
        conn.row_factory = sqlite3.Row
        row = dict(conn.execute("SELECT * FROM comparisons WHERE flyer_item_id=2 LIMIT 1").fetchone())
        payload = json.loads(row["payload"])
        payload.update(geography_id=price["geography_id"], reference_month=price["ref_month"])
        conn.execute("DELETE FROM comparisons WHERE flyer_item_id=2 AND scope_code<>?", (row["scope_code"],))
        conn.execute("UPDATE comparisons SET payload=? WHERE flyer_item_id=2", (json.dumps(payload),))
        conn.execute("UPDATE matches SET product_id=? WHERE flyer_item_id=2", (price["product_id"],))
    plan = remove_source(config, "statscan", [1])
    assert plan["records"] > 0
    remove_source(config, "statscan", [1], plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT 1 FROM matches WHERE flyer_item_id=2").fetchone()
        assert conn.execute("SELECT 1 FROM comparisons WHERE flyer_item_id=2").fetchone()
    with readonly(config.statscan) as conn:
        assert {row[0] for row in conn.execute("SELECT ingest_run_id FROM prices")} == {newer}


def test_cascade_removes_archived_copies(config):
    with sqlite3.connect(config.benchmark) as conn:
        conn.row_factory = sqlite3.Row
        row = dict(conn.execute("SELECT * FROM matches WHERE flyer_item_id=2").fetchone())
        comps = [dict(r) for r in conn.execute("SELECT * FROM comparisons WHERE flyer_item_id=2")]
        conn.execute(
            "INSERT INTO archived_matches VALUES(?,?,?,?,?)",
            (row["item_key"], "2026-11-01", row["expires_at"], json.dumps(row), json.dumps(comps)),
        )
    plan = remove_source(config, "flyers", [1])
    assert plan["dependencies"]["archived"] == 1
    remove_source(config, "flyers", [1], plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        assert not conn.execute("SELECT 1 FROM archived_matches").fetchone()


def test_stale_cascade_preview_rejects_all_changes_before_source_deletion(config):
    plan = remove_source(config, "flyers", [1])
    with sqlite3.connect(config.benchmark) as conn:
        conn.execute("UPDATE comparisons SET confidence='low'")
    source = config.flyer.read_bytes()
    with pytest.raises(ValueError, match="changed"):
        remove_source(config, "flyers", [1], plan["fingerprint"])
    assert config.flyer.read_bytes() == source
    assert not (config.state / "cleanup-backups").exists()


def test_cascade_lock_and_publish_failure_preserve_source(config, monkeypatch):
    from grocery_pipeline.matcher import cascade

    with lock(Path(str(config.benchmark) + ".lock")):
        with pytest.raises(BlockingIOError):
            remove_source(config, "flyers", [1])
    plan = remove_source(config, "flyers", [1])
    source, derived = config.flyer.read_bytes(), config.benchmark.read_bytes()

    def fail(_):
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(cascade, "compact_connection", fail)
    with pytest.raises(sqlite3.OperationalError):
        remove_source(config, "flyers", [1], plan["fingerprint"])
    assert config.flyer.read_bytes() == source
    assert config.benchmark.read_bytes() == derived


def test_source_failure_after_cascade_keeps_facts_and_does_not_leave_dangling_caches(config):
    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "CREATE TRIGGER refuse_delete BEFORE DELETE ON items BEGIN SELECT RAISE(ABORT,'test failure'); END"
        )
    plan = remove_source(config, "flyers", [1])
    with pytest.raises(sqlite3.IntegrityError):
        remove_source(config, "flyers", [1], plan["fingerprint"])
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == plan["items"]
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT COUNT(*) FROM comparisons").fetchone()[0] == 0


def test_delayed_cleanup_is_queued_and_worker_retries_automatically(config, monkeypatch):
    from grocery_pipeline import storage_cleanup
    from grocery_pipeline.common import db

    queued = []
    monkeypatch.setattr(storage_cleanup, "schedule", lambda config: queued.append(config.flyer))
    monkeypatch.setattr(db, "compact_connection", lambda conn: False)
    plan = remove_source(config, "flyers", [1])
    result = remove_source(config, "flyers", [1], plan["fingerprint"])
    assert result["removed"] and not result["compacted"]
    assert "retry automatically" in result["storageWarning"]
    assert queued == [config.flyer]
    path = config.state / "storage-cleanup.json"
    atomic_json(path, {"pending": True, "requested_at": "request-1"})
    calls = []

    def compact(_):
        calls.append(1)
        return {"compacted": len(calls) > 1}

    monkeypatch.setattr(storage_cleanup, "compact_flyer_storage", compact)
    monkeypatch.setattr(storage_cleanup.time, "sleep", lambda _: None)
    storage_cleanup.run(config)
    assert len(calls) == 2
    assert json.loads(path.read_text())["pending"] is False
