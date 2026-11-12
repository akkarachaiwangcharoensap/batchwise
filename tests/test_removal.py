"""Per-update removal preserves newer data and never promotes old comparisons."""

from contextlib import contextmanager
from dataclasses import replace
import sqlite3

import pytest

from flyer_ingest import remove_update
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import readonly
from grocery_pipeline.matcher.persist import rebuild
from grocery_pipeline.matcher.remove import preview, remove_build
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


def test_flyer_update_removal_preserves_newer_records_and_other_sources(config):
    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(2,'2026-11-10','2026-11-10','ok')"
        )
        conn.execute("UPDATE items SET last_seen_run_id=2 WHERE id=2")
        conn.execute("UPDATE flyers SET last_seen_run_id=2")
        count = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    reference = config.statscan.read_bytes()
    before = config.flyer.read_bytes()
    plan = remove_update(str(config.flyer), config.state / "cleanup-backups", 1)
    assert config.flyer.read_bytes() == before
    assert plan["items"] == count - 1 and plan["flyers"] == 0
    remove_update(str(config.flyer), config.state / "cleanup-backups", 1, plan["fingerprint"])
    with readonly(config.flyer) as conn:
        assert [row[0] for row in conn.execute("SELECT id FROM items")] == [2]
        assert conn.execute("SELECT id FROM fetch_runs").fetchone()[0] == 2
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
    assert config.statscan.read_bytes() == reference
    with readonly(next((config.state / "cleanup-backups").glob("*.db"))) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == count


def test_empty_flyer_and_selected_history_removed(config):
    plan = remove_update(str(config.flyer), config.state / "cleanup-backups", 1)
    assert plan["items"] > 0 and plan["flyers"] > 0
    remove_update(str(config.flyer), config.state / "cleanup-backups", 1, plan["fingerprint"])
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM flyers").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM fetch_runs").fetchone()[0] == 0


def test_flyer_history_only_removal_and_stale_preview(config):
    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(2,'2026-11-10','2026-11-10','ok')"
        )
        conn.execute("UPDATE items SET last_seen_run_id=2")
        conn.execute("UPDATE flyers SET last_seen_run_id=2")
    plan = remove_update(str(config.flyer), config.state / "cleanup-backups", 1)
    assert plan["historyOnly"]
    remove_update(str(config.flyer), config.state / "cleanup-backups", 1, plan["fingerprint"])
    plan = remove_update(str(config.flyer), config.state / "cleanup-backups", 2)
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE items SET price=9 WHERE id=2")
    with pytest.raises(ValueError, match="Data changed"):
        remove_update(str(config.flyer), config.state / "cleanup-backups", 2, plan["fingerprint"])


def test_running_flyer_update_and_delete_failure_keep_data(config):
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE fetch_runs SET status='running'")
    with pytest.raises(ValueError, match="still running"):
        remove_update(str(config.flyer), config.state / "cleanup-backups", 1)
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE fetch_runs SET status='ok'")
        conn.execute(
            "CREATE TRIGGER refuse_delete BEFORE DELETE ON items BEGIN SELECT RAISE(ABORT,'test failure'); END"
        )
    plan = remove_update(str(config.flyer), config.state / "cleanup-backups", 1)
    with pytest.raises(sqlite3.IntegrityError):
        remove_update(str(config.flyer), config.state / "cleanup-backups", 1, plan["fingerprint"])
    assert remove_update(str(config.flyer), config.state / "cleanup-backups", 1)["items"] == plan["items"]


def test_remove_current_comparisons_preserves_sources_and_can_rebuild(config):
    flyer, statscan = config.flyer.read_bytes(), config.statscan.read_bytes()
    with readonly(config.benchmark) as conn:
        run = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
    plan = remove_build(config, run)
    assert plan["items"] > 0 and plan["comparisons"] >= plan["items"]
    remove_build(config, run, plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM comparisons").fetchone()[0] == 0
        assert conn.execute("SELECT removed_at FROM build_runs WHERE id=?", (run,)).fetchone()[0]
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
    assert config.flyer.read_bytes() == flyer and config.statscan.read_bytes() == statscan
    assert rebuild(config)["changed"]
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == plan["items"]
        assert (
            conn.execute("SELECT removed_at FROM build_runs ORDER BY id DESC LIMIT 1").fetchone()[0] is None
        )


def test_remove_old_build_keeps_current_and_rejects_stale_target(config):
    with readonly(config.benchmark) as conn:
        old = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE items SET updated_at='2099-01-01' WHERE id=2")
    rebuild(config)
    plan = remove_build(config, old)
    assert plan["historyOnly"]
    remove_build(config, old, plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        current = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
        assert current > old
        assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] > 0
    plan = remove_build(config, current)
    with sqlite3.connect(config.benchmark) as conn:
        conn.execute("UPDATE matches SET explanation='Changed'")
    with pytest.raises(ValueError, match="Data changed"):
        remove_build(config, current, plan["fingerprint"])


def test_comparison_publish_failure_preserves_previous_data(config, monkeypatch):
    from grocery_pipeline.matcher import remove

    original = remove.staging

    @contextmanager
    def failing(*args, **kwargs):
        with original(*args, **kwargs) as conn:
            yield conn
            raise ValueError("publish failed")

    monkeypatch.setattr(remove, "staging", failing)
    with readonly(config.benchmark) as conn:
        run = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
        plan = preview(conn, run)
    before = config.benchmark.read_bytes()
    with pytest.raises(ValueError, match="publish failed"):
        remove_build(config, run, plan["fingerprint"])
    assert config.benchmark.read_bytes() == before


def test_removal_migrates_an_older_comparison_database(config):
    with sqlite3.connect(config.benchmark) as conn:
        conn.execute("ALTER TABLE build_runs DROP COLUMN removed_at")
        conn.execute("DELETE FROM schema_migrations WHERE version=4")
        run = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
    plan = remove_build(config, run)
    remove_build(config, run, plan["fingerprint"])
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT removed_at FROM build_runs WHERE id=?", (run,)).fetchone()[0]
        assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 0


def test_flyer_batch_removes_shared_flyer_once_with_one_backup(config):
    from flyer_ingest import remove_updates

    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(2,'2026-11-10','2026-11-10','ok')"
        )
        conn.execute("UPDATE items SET last_seen_run_id=2 WHERE id=2")
        conn.execute("UPDATE flyers SET last_seen_run_id=2")
        count = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    plan = remove_updates(str(config.flyer), config.state / "cleanup-backups", [2, 1])
    assert plan["entries"] == 2 and plan["items"] == count and plan["flyers"] > 0
    remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2], plan["fingerprint"])
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM flyers").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM fetch_runs").fetchone()[0] == 0
    assert len(list((config.state / "cleanup-backups").glob("*.db"))) == 1


def test_flyer_batch_preserves_unselected_newer_data_and_rejects_changed_selection(config):
    from flyer_ingest import remove_updates

    with sqlite3.connect(config.flyer) as conn:
        for run_id in (2, 3):
            conn.execute(
                "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(?,'2026-11-10','2026-11-10','ok')",
                (run_id,),
            )
        conn.execute("UPDATE items SET last_seen_run_id=id WHERE id IN (2,3)")
        conn.execute("UPDATE flyers SET last_seen_run_id=3")
    plan = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2])
    remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2], plan["fingerprint"])
    with readonly(config.flyer) as conn:
        assert [row[0] for row in conn.execute("SELECT id FROM items")] == [3]
        assert [row[0] for row in conn.execute("SELECT id FROM fetch_runs")] == [3]
    with pytest.raises(ValueError, match="already removed"):
        remove_updates(str(config.flyer), config.state / "cleanup-backups", [2, 3])
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 1


def test_flyer_batch_rolls_back_after_a_delete_failure(config):
    from flyer_ingest import remove_updates

    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(2,'2026-11-10','2026-11-10','ok')"
        )
        conn.execute("UPDATE items SET last_seen_run_id=2 WHERE id=2")
        conn.execute(
            "CREATE TRIGGER refuse_second BEFORE DELETE ON items WHEN OLD.id=2 BEGIN SELECT RAISE(ABORT,'test failure'); END"
        )
    plan = remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2])
    with pytest.raises(sqlite3.IntegrityError):
        remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2], plan["fingerprint"])
    assert (
        remove_updates(str(config.flyer), config.state / "cleanup-backups", [1, 2])["items"] == plan["items"]
    )
    with readonly(config.flyer) as conn:
        assert conn.execute("SELECT COUNT(*) FROM fetch_runs").fetchone()[0] == 2


def test_comparison_batch_removes_selected_builds_with_one_backup(config):
    from grocery_pipeline.matcher.remove import remove_builds

    with readonly(config.benchmark) as conn:
        first = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE items SET updated_at='2099-01-01' WHERE id=2")
    rebuild(config)
    with readonly(config.benchmark) as conn:
        second = conn.execute("SELECT MAX(id) FROM build_runs").fetchone()[0]
    plan = remove_builds(config, [first, second])
    assert plan["entries"] == 2 and plan["items"] > 0
    remove_builds(config, [second, first], plan["fingerprint"])
    assert len(list((config.state / "cleanup-backups").glob("*.db"))) == 1
    with readonly(config.benchmark) as conn:
        assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 0
        assert all(row[0] for row in conn.execute("SELECT removed_at FROM build_runs"))
    assert rebuild(config)["changed"]


@pytest.mark.parametrize("ids", [[], [1, 1], [True], [-1], list(range(1, 102))])
def test_invalid_batches_are_rejected(config, ids):
    from flyer_ingest import remove_updates
    from grocery_pipeline.matcher.remove import remove_builds

    with pytest.raises(ValueError):
        remove_updates(str(config.flyer), config.state / "cleanup-backups", ids)
    with pytest.raises(ValueError):
        remove_builds(config, ids)
