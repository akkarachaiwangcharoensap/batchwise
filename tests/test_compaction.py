"""Measure file bytes and free pages, rather than just logical row removal."""

from dataclasses import replace
import sqlite3

import pytest

from flyer_ingest import compact_flyer_storage, remove_updates
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import compact_live, database_bytes, readonly
from grocery_pipeline.matcher.remove import compact_comparison_storage, remove_builds
from tests.setup_fixture import build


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


def inflate(path, table, column):
    with sqlite3.connect(path) as conn:
        conn.execute(f"UPDATE {table} SET {column}=?", ("x" * 12000,))
        conn.commit()
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")


def test_deleting_all_flyers_shrinks_database_and_wal_with_a_live_reader(config):
    inflate(config.flyer, "items", "raw_json")
    # Keep the same kind of idle read-only connection the web app holds.
    with readonly(config.flyer) as observer:
        observer.execute("SELECT COUNT(*) FROM items").fetchone()
        before = database_bytes(config.flyer)
        plan = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1])
        result = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1], plan["fingerprint"])
        after = database_bytes(config.flyer)
        assert result["compacted"] is True
        assert after < before / 4
        assert result["storageAfter"] == after
        assert result["reclaimedBytes"] == before - after
        assert observer.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
        assert observer.execute("PRAGMA freelist_count").fetchone()[0] == 0
        assert not observer.execute("PRAGMA foreign_key_check").fetchall()
    with readonly(next((config.state / "cleanup-backups").glob("*.db"))) as backup:
        assert backup.execute("SELECT COUNT(*) FROM items").fetchone()[0] > 0


def test_comparison_deletion_publishes_a_compact_file(config):
    inflate(config.benchmark, "comparisons", "payload")
    before = database_bytes(config.benchmark)
    source = config.flyer.read_bytes(), config.statscan.read_bytes()
    with readonly(config.benchmark) as conn:
        ids = [row[0] for row in conn.execute("SELECT id FROM build_runs")]
    plan = remove_builds(config, ids)
    result = remove_builds(config, ids, plan["fingerprint"])
    assert result["compacted"] is True
    assert database_bytes(config.benchmark) < before / 4
    assert result["reclaimedBytes"] == before - database_bytes(config.benchmark)
    assert (config.flyer.read_bytes(), config.statscan.read_bytes()) == source
    with readonly(config.benchmark) as conn:
        assert conn.execute("PRAGMA freelist_count").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM comparisons").fetchone()[0] == 0


@pytest.mark.parametrize(
    "dataset,table,column", [("flyer", "items", "raw_json"), ("benchmark", "comparisons", "payload")]
)
def test_reclaim_previously_deleted_data_without_changing_remaining_records(config, dataset, table, column):
    path = getattr(config, dataset)
    inflate(path, table, column)
    with sqlite3.connect(path) as conn:
        conn.execute(f"DELETE FROM {table}")
        conn.commit()
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    before = database_bytes(path)
    result = compact_flyer_storage(str(path)) if dataset == "flyer" else compact_comparison_storage(config)
    assert result["compacted"] is True
    assert database_bytes(path) < before / 4
    with readonly(path) as conn:
        assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        assert conn.execute("PRAGMA freelist_count").fetchone()[0] == 0


def test_wal_reader_reports_delayed_reclamation_and_retry_succeeds(tmp_path):
    path = tmp_path / "live.db"
    conn = sqlite3.connect(path, timeout=0.01)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("CREATE TABLE facts(id INTEGER PRIMARY KEY, data TEXT)")
    conn.execute("INSERT INTO facts(data) VALUES(?)", ("x" * 100000,))
    conn.commit()
    reader = sqlite3.connect(path)
    reader.execute("BEGIN")
    reader.execute("SELECT * FROM facts").fetchone()
    conn.execute("DELETE FROM facts")
    conn.commit()
    result = compact_live(conn, path)
    assert result["compacted"] is False
    assert "open database reader" in result["storageWarning"]
    assert conn.execute("SELECT COUNT(*) FROM facts").fetchone()[0] == 0
    reader.close()
    result = compact_live(conn, path)
    assert result["compacted"] is True
    assert database_bytes(path) < 20000
    conn.close()


def test_compaction_error_does_not_misreport_committed_flyer_deletion(config, monkeypatch):
    from grocery_pipeline.common import db

    def fail(_):
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(db, "compact_connection", fail)
    plan = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1])
    result = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1], plan["fingerprint"])
    assert result["removed"] and result["backupCreated"]
    assert result["compacted"] is False
    assert "Storage cleanup could not finish" in result["storageWarning"]
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0


def test_comparison_compaction_failure_keeps_published_data(config, monkeypatch):
    from grocery_pipeline.matcher import remove

    def fail(_):
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(remove, "compact_connection", fail)
    with readonly(config.benchmark) as conn:
        ids = [row[0] for row in conn.execute("SELECT id FROM build_runs")]
    plan = remove_builds(config, ids)
    before = config.benchmark.read_bytes()
    with pytest.raises(sqlite3.OperationalError):
        remove_builds(config, ids, plan["fingerprint"])
    assert config.benchmark.read_bytes() == before
