"""Manage all datasets and app-owned artifacts using temporary files only."""

from dataclasses import replace
import sqlite3
import uuid

import pytest

from flyer_ingest import clear_flyer_data
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import readonly
from grocery_pipeline.files import inventory, remove_files
from grocery_pipeline.matcher.remove import clear_comparisons
from grocery_pipeline.statscan.load import refresh
from grocery_pipeline.statscan.remove import compact_monthly_storage, remove_imports
from tests.setup_fixture import build


@pytest.fixture
def config(tmp_path):
    build(tmp_path)
    return replace(
        Config.env(),
        flyer=tmp_path / "flyers.db",
        statscan=tmp_path / "statscan.db",
        benchmark=tmp_path / "benchmark.db",
        raw=tmp_path / "raw",
        state=tmp_path / "state",
    )


def add_import(config):
    with sqlite3.connect(config.statscan) as conn:
        conn.row_factory = sqlite3.Row
        row = dict(conn.execute("SELECT * FROM ingest_runs ORDER BY id DESC LIMIT 1").fetchone())
        row.pop("id")
        row["generation_id"] = str(uuid.uuid4())
        row["rows_read"] = 1
        identifier = conn.execute(
            f"INSERT INTO ingest_runs ({','.join(row)}) VALUES ({','.join('?' for _ in row)})",
            tuple(row.values()),
        ).lastrowid
        key = conn.execute("SELECT product_id,geography_id,ref_month FROM prices LIMIT 1").fetchone()
        conn.execute(
            "UPDATE prices SET ingest_run_id=? WHERE product_id=? AND geography_id=? AND ref_month=?",
            (identifier, *key),
        )
    return identifier, row["generation_id"]


def test_monthly_removal_preserves_newer_observations_and_invalidates_generation(config):
    newer, generation = add_import(config)
    sources = config.flyer.read_bytes(), config.benchmark.read_bytes()
    before = config.statscan.read_bytes()
    plan = remove_imports(config, [1])
    assert plan["records"] > 0 and config.statscan.read_bytes() == before
    result = remove_imports(config, [1], plan["fingerprint"])
    assert result["removed"] and result["compacted"]
    with readonly(config.statscan) as conn:
        assert conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0] == 1
        assert conn.execute("SELECT ingest_run_id FROM prices").fetchone()[0] == newer
        assert conn.execute("SELECT generation_id FROM ingest_runs").fetchone()[0] != generation
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
    assert (config.flyer.read_bytes(), config.benchmark.read_bytes()) == sources
    assert '"manual_removal": true' in (config.state / "statscan-check.json").read_text()
    assert len(list((config.state / "cleanup-backups").glob("monthly-averages-*.db"))) == 1


def test_monthly_clear_removes_all_reference_rows_and_refresh_restores_them(config):
    plan = remove_imports(config, None)
    assert plan["records"] > 0
    remove_imports(config, None, plan["fingerprint"])
    with readonly(config.statscan) as conn:
        for table in ("prices", "products", "geographies", "ingest_runs", "product_search"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
        assert conn.execute("PRAGMA freelist_count").fetchone()[0] == 0
    assert refresh(config, replay=config.flyer.parent / "fixture.zip")["changed"]
    with readonly(config.statscan) as conn:
        assert conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0] == plan["records"]


def test_monthly_batch_and_stale_preview(config):
    newer, _ = add_import(config)
    plan = remove_imports(config, [1, newer])
    with sqlite3.connect(config.statscan) as conn:
        conn.execute("UPDATE prices SET value=999 WHERE ingest_run_id=?", (newer,))
    with pytest.raises(ValueError, match="changed"):
        remove_imports(config, [1, newer], plan["fingerprint"])
    plan = remove_imports(config, [newer, 1])
    remove_imports(config, [1, newer], plan["fingerprint"])
    with readonly(config.statscan) as conn:
        assert conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0] == 0
    assert len(list((config.state / "cleanup-backups").glob("*.db"))) == 1


def test_monthly_publish_failure_preserves_source(config, monkeypatch):
    from grocery_pipeline.statscan import remove

    def fail(_):
        raise sqlite3.OperationalError("disk full")

    monkeypatch.setattr(remove, "compact_connection", fail)
    plan = remove_imports(config, None)
    before = config.statscan.read_bytes()
    with pytest.raises(sqlite3.OperationalError):
        remove_imports(config, None, plan["fingerprint"])
    assert config.statscan.read_bytes() == before


def test_all_dataset_clear_preserves_schemas_and_other_sources(config):
    stats = config.statscan.read_bytes()
    comparison = clear_comparisons(config)
    clear_comparisons(config, comparison["fingerprint"])
    flyer = clear_flyer_data(str(config.flyer), config.state / "cleanup-backups")
    clear_flyer_data(str(config.flyer), config.state / "cleanup-backups", flyer["fingerprint"])
    with readonly(config.benchmark) as conn:
        for table in ("comparisons", "matches", "archived_matches", "build_runs", "curated_overrides"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
    with readonly(config.flyer) as conn:
        for table in ("items", "flyers", "flyer_locations", "merchants", "locations", "fetch_runs"):
            assert conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
    assert config.statscan.read_bytes() == stats


def test_file_deletion_is_confined_to_inventory_and_preserves_live_datasets(config):
    backup_dir = config.state / "cleanup-backups"
    backup_dir.mkdir(parents=True)
    backup = backup_dir / f"flyers-{uuid.uuid4()}.db"
    backup.write_bytes(b"backup")
    unrelated = backup_dir / "important.txt"
    unrelated.write_text("keep")
    link = backup_dir / f"flyers-{uuid.uuid4()}.db"
    link.symlink_to(config.flyer)
    before = config.flyer.read_bytes(), config.statscan.read_bytes(), config.benchmark.read_bytes()
    files = inventory(config, "backups")
    assert f"file:{backup.name}" in files
    assert f"file:{link.name}" not in files
    with pytest.raises(ValueError):
        remove_files(config, "backups", ["file:../../flyers.db"])
    plan = remove_files(config, "backups", [f"file:{backup.name}"])
    assert backup.exists()
    result = remove_files(config, "backups", [f"file:{backup.name}"], plan["fingerprint"])
    assert result["removedFiles"] == 1 and not backup.exists()
    assert result["reclaimedBytes"] == 6
    assert unrelated.exists() and link.exists()
    assert (config.flyer.read_bytes(), config.statscan.read_bytes(), config.benchmark.read_bytes()) == before


def test_download_clear_and_stale_file_preview(config):
    file = config.raw / ("a" * 64 + ".zip")
    file.write_bytes(b"source")
    plan = remove_files(config, "downloads", [f"file:{file.name}"])
    file.write_bytes(b"updated source")
    with pytest.raises(ValueError, match="changed"):
        remove_files(config, "downloads", [f"file:{file.name}"], plan["fingerprint"])
    plan = remove_files(config, "downloads", None)
    remove_files(config, "downloads", None, plan["fingerprint"])
    assert not inventory(config, "downloads")
    assert config.statscan.exists()


def test_monthly_compaction_preserves_records(config):
    with readonly(config.statscan) as conn:
        count = conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0]
    assert compact_monthly_storage(config)["compacted"]
    with readonly(config.statscan) as conn:
        assert conn.execute("SELECT COUNT(*) FROM prices").fetchone()[0] == count
