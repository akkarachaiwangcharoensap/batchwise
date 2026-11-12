"""Remove one comparison build through matcher-owned, staged publication."""

from __future__ import annotations

from pathlib import Path
import sqlite3

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import (
    cleanup_backup,
    compact_connection,
    database_bytes,
    digest,
    lock,
    migrate,
    now,
    readonly,
    staging,
)


def preview(conn: sqlite3.Connection, run_id: int) -> dict:
    row = conn.execute("SELECT * FROM build_runs WHERE id=?", (run_id,)).fetchone()
    if not row or dict(row).get("removed_at"):
        raise ValueError("This comparison update was already removed. Reload the data list.")
    run = {**dict(row), "removed_at": None}
    matches = [
        dict(r)
        for r in conn.execute("SELECT * FROM matches WHERE build_run_id=? ORDER BY item_key", (run_id,))
    ]
    comparisons = [
        dict(r)
        for r in conn.execute(
            "SELECT c.* FROM comparisons c JOIN matches m USING(item_key) WHERE m.build_run_id=? ORDER BY c.item_key,c.scope_code",
            (run_id,),
        )
    ]
    archives = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM archived_matches WHERE json_valid(match_json) AND json_extract(match_json,'$.build_run_id')=? ORDER BY item_key",
            (run_id,),
        )
    ]
    return {
        "target": {"dataset": "matcher", "id": run_id},
        "fingerprint": digest([run, matches, comparisons, archives]),
        "items": len(matches),
        "comparisons": len(comparisons),
        "archived": len(archives),
        "flyers": 0,
        "historyOnly": not matches and not comparisons and not archives,
    }


def preview_builds(conn: sqlite3.Connection, run_ids: list[int]) -> dict:
    plans = [preview(conn, run_id) for run_id in run_ids]
    result = {
        "targets": [{"dataset": "matcher", "id": value} for value in run_ids],
        "fingerprint": plans[0]["fingerprint"]
        if len(plans) == 1
        else digest([run_ids, [plan["fingerprint"] for plan in plans]]),
        "entries": len(run_ids),
        **{key: sum(plan[key] for plan in plans) for key in ("items", "comparisons", "archived", "flyers")},
        "historyOnly": all(plan["historyOnly"] for plan in plans),
    }
    if len(run_ids) == 1:
        result["target"] = result["targets"][0]
    return result


def remove_builds(config: Config, run_ids: list[int], expected: str | None = None) -> dict:
    if (
        not run_ids
        or len(run_ids) > 100
        or any(type(value) is not int or value < 1 for value in run_ids)
        or len(set(run_ids)) != len(run_ids)
    ):
        raise ValueError("Select up to 100 unique comparison updates.")
    run_ids = sorted(run_ids)
    with lock(Path(str(config.benchmark) + ".lock"), blocking=False):
        with readonly(config.benchmark) as conn:
            result = preview_builds(conn, run_ids)
        if expected is None:
            return result
        if result["fingerprint"] != expected:
            raise ValueError("Data changed since the preview. Review the selected updates again.")
        before = database_bytes(config.benchmark)
        cleanup_backup(config.benchmark, config.state / "cleanup-backups", "comparisons")
        with staging(config.benchmark) as conn:
            migrate(conn, Path(__file__).parent / "migrations")
            if preview_builds(conn, run_ids)["fingerprint"] != expected:
                raise ValueError("Data changed since the preview. Review the selected updates again.")
            for run_id in run_ids:
                conn.execute(
                    "DELETE FROM comparisons WHERE item_key IN (SELECT item_key FROM matches WHERE build_run_id=?)",
                    (run_id,),
                )
                conn.execute("DELETE FROM matches WHERE build_run_id=?", (run_id,))
                conn.execute(
                    "DELETE FROM archived_matches WHERE json_valid(match_json) AND json_extract(match_json,'$.build_run_id')=?",
                    (run_id,),
                )
                # Keep removal markers so older history never becomes live.
                conn.execute("UPDATE build_runs SET removed_at=? WHERE id=?", (now(), run_id))
            conn.commit()
            compact_connection(conn)
        after = database_bytes(config.benchmark)
        return {
            **result,
            "removed": True,
            "backupCreated": True,
            "compacted": True,
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }


def remove_build(config: Config, run_id: int, expected: str | None = None) -> dict:
    return remove_builds(config, [run_id], expected)


def compact_comparison_storage(config: Config) -> dict:
    """Compact the immutable published snapshot without changing its records."""
    with lock(Path(str(config.benchmark) + ".lock"), blocking=False):
        before = database_bytes(config.benchmark)
        with staging(config.benchmark) as conn:
            compact_connection(conn)
        after = database_bytes(config.benchmark)
        return {
            "compacted": True,
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }


def clear_comparisons(config: Config, expected: str | None = None) -> dict:
    from grocery_pipeline.common.db import dataset_fingerprint

    tables = {
        "comparisons": "item_key,scope_code",
        "matches": "item_key",
        "archived_matches": "item_key",
        "curated_overrides": "seed_id",
        "build_runs": "id",
    }

    def plan(conn):
        fingerprint, counts = dataset_fingerprint(conn, tables)
        return {
            "fingerprint": fingerprint,
            "entries": counts["build_runs"],
            "metadataRecords": counts["curated_overrides"],
            "items": counts["matches"],
            "comparisons": counts["comparisons"],
            "archived": counts["archived_matches"],
            "flyers": 0,
            "historyOnly": not counts["matches"]
            and not counts["comparisons"]
            and not counts["archived_matches"],
        }

    with lock(Path(str(config.benchmark) + ".lock"), blocking=False):
        with readonly(config.benchmark) as conn:
            result = plan(conn)
        if expected is None:
            return result
        if result["fingerprint"] != expected:
            raise ValueError("Comparison data changed. Review again.")
        before = database_bytes(config.benchmark)
        cleanup_backup(config.benchmark, config.state / "cleanup-backups", "comparisons")
        with staging(config.benchmark) as conn:
            if plan(conn)["fingerprint"] != expected:
                raise ValueError("Comparison data changed. Review again.")
            for table in tables:
                conn.execute(f"DELETE FROM {table}")
            conn.commit()
            compact_connection(conn)
        after = database_bytes(config.benchmark)
        return {
            **result,
            "removed": True,
            "backupCreated": True,
            "compacted": True,
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }
