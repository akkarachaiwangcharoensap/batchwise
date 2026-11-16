"""StatCan-owned maintenance of imported monthly observations."""

from __future__ import annotations

from pathlib import Path
import uuid

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import (
    atomic_json,
    cleanup_backup,
    compact_connection,
    database_bytes,
    dataset_fingerprint,
    digest,
    lock,
    now,
    readonly,
    read_json,
    staging,
)

TABLES = {
    "prices": "product_id,geography_id,ref_month",
    "products": "product_id",
    "geographies": "geography_id",
    "ingest_runs": "id",
}


def preview(conn, run_ids: list[int] | None) -> dict:
    if run_ids is None:
        fingerprint, counts = dataset_fingerprint(conn, TABLES)
        return {
            "fingerprint": fingerprint,
            "entries": counts["ingest_runs"],
            "records": counts["prices"],
            "products": counts["products"],
            "geographies": counts["geographies"],
            "historyOnly": not counts["prices"],
        }
    marks = ",".join("?" for _ in run_ids)
    runs = [
        dict(row)
        for row in conn.execute(f"SELECT * FROM ingest_runs WHERE id IN ({marks}) ORDER BY id", run_ids)
    ]
    if len(runs) != len(run_ids):
        raise ValueError("A selected monthly-average import was already removed. Reload the data list.")
    rows = [
        dict(row)
        for row in conn.execute(
            f"SELECT * FROM prices WHERE ingest_run_id IN ({marks}) ORDER BY product_id,geography_id,ref_month",
            run_ids,
        )
    ]
    return {
        "fingerprint": digest([runs, rows]),
        "entries": len(run_ids),
        "records": len(rows),
        "historyOnly": not rows,
    }


def remove_imports(
    config: Config, run_ids: list[int] | None, expected: str | None = None, *, cascade=None
) -> dict:
    if run_ids is not None:
        if (
            not run_ids
            or len(run_ids) > 100
            or any(type(value) is not int or value < 1 for value in run_ids)
            or len(set(run_ids)) != len(run_ids)
        ):
            raise ValueError("Select up to 100 unique monthly-average imports.")
        run_ids = sorted(run_ids)
    with lock(Path(str(config.statscan) + ".lock"), blocking=False):
        with readonly(config.statscan) as conn:
            result = preview(conn, run_ids)
            source_fingerprint = result["fingerprint"]
            if cascade:
                result = cascade(conn, result)
        if expected is None:
            return result
        if result["fingerprint"] != expected:
            raise ValueError("Monthly-average data changed. Review the selection again.")
        before = database_bytes(config.statscan)
        cleanup_backup(config.statscan, config.state / "cleanup-backups", "monthly-averages")
        with staging(config.statscan) as conn:
            if preview(conn, run_ids)["fingerprint"] != source_fingerprint:
                raise ValueError("Monthly-average data changed. Review the selection again.")
            if cascade:
                cascade(conn, result, apply=True)
            previous_check = read_json(config.state / "statscan-check.json", {})
            atomic_json(
                config.state / "statscan-check.json",
                {
                    "checked_at": previous_check.get("checked_at"),
                    "invalidated_at": now(),
                    "manual_removal": True,
                },
            )
            if run_ids is None:
                conn.execute("DELETE FROM prices")
                conn.execute("DELETE FROM ingest_runs")
            else:
                marks = ",".join("?" for _ in run_ids)
                conn.execute(f"DELETE FROM prices WHERE ingest_run_id IN ({marks})", run_ids)
                conn.execute(f"DELETE FROM ingest_runs WHERE id IN ({marks})", run_ids)
            conn.execute(
                "DELETE FROM products WHERE NOT EXISTS(SELECT 1 FROM prices WHERE prices.product_id=products.product_id)"
            )
            conn.execute(
                "DELETE FROM geographies WHERE NOT EXISTS(SELECT 1 FROM prices WHERE prices.geography_id=geographies.geography_id)"
            )
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name='product_search'").fetchone():
                conn.execute(
                    "DELETE FROM product_search WHERE product_id NOT IN (SELECT product_id FROM products)"
                )
            if result["records"]:
                # The current dataset changed even if its newest import remains.
                conn.execute(
                    "UPDATE ingest_runs SET generation_id=? WHERE id=(SELECT MAX(id) FROM ingest_runs)",
                    (str(uuid.uuid4()),),
                )
            conn.commit()
            compact_connection(conn)
        after = database_bytes(config.statscan)
        return {
            **result,
            "removed": True,
            "backupCreated": True,
            "compacted": True,
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }


def compact_monthly_storage(config: Config) -> dict:
    with lock(Path(str(config.statscan) + ".lock"), blocking=False):
        before = database_bytes(config.statscan)
        with staging(config.statscan) as conn:
            compact_connection(conn)
        after = database_bytes(config.statscan)
        return {
            "compacted": True,
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }
