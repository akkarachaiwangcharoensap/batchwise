"""Matcher-owned cascading removal when an imported source is deleted.

Source adapters call this under their writer lock. Matcher publication happens
first: a failed source deletion can lose rebuildable caches, never source facts.
"""

from __future__ import annotations

from contextlib import ExitStack
import json
import hashlib
from pathlib import Path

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


class SourceCascade:
    def __init__(self, config, dataset, run_ids, stack: ExitStack):
        self.config = config
        self.dataset = dataset
        self.run_ids = run_ids
        self.stack = stack
        self.locked = False
        self.plan = None
        self.storage = None

    def affected(self, source, conn):
        matches = [dict(row) for row in conn.execute("SELECT * FROM matches ORDER BY item_key")]
        builds = [dict(row) for row in conn.execute("SELECT * FROM build_runs ORDER BY id")]
        keys, observations, products, generations, flyer_ids = set(), set(), set(), set(), set()
        source_pairs = set()
        if self.dataset == "flyers":
            marks = ",".join("?" for _ in self.run_ids or [])
            where = f"WHERE i.last_seen_run_id IN ({marks})" if self.run_ids is not None else ""
            for row in source.execute(
                f"SELECT i.source_item_id,f.source_flyer_id,f.valid_from,f.valid_to FROM items i JOIN flyers f ON f.id=i.flyer_id {where}",
                self.run_ids or [],
            ):
                source_pairs.add((row["source_flyer_id"], row["source_item_id"]))
                keys.add(
                    digest(
                        [
                            "v1",
                            row["source_flyer_id"],
                            row["source_item_id"],
                            row["valid_from"],
                            row["valid_to"],
                        ]
                    )
                )
            for row in source.execute(
                f"SELECT f.source_flyer_id FROM flyers f WHERE f.last_seen_run_id IN ({marks}) AND NOT EXISTS (SELECT 1 FROM items i WHERE i.flyer_id=f.id AND (i.last_seen_run_id IS NULL OR i.last_seen_run_id NOT IN ({marks})))"
                if self.run_ids is not None
                else "SELECT source_flyer_id FROM flyers",
                [*self.run_ids, *self.run_ids] if self.run_ids is not None else [],
            ):
                flyer_ids.add(row[0])
        else:
            marks = ",".join("?" for _ in self.run_ids or [])
            where = f"WHERE ingest_run_id IN ({marks})" if self.run_ids is not None else ""
            observations = {
                tuple(row)
                for row in source.execute(
                    f"SELECT product_id,geography_id,ref_month FROM prices {where}", self.run_ids or []
                )
            }
            products = (
                {row[0] for row in source.execute("SELECT product_id FROM products")}
                - {
                    row[0]
                    for row in source.execute(
                        f"SELECT DISTINCT product_id FROM prices WHERE ingest_run_id NOT IN ({marks})",
                        self.run_ids,
                    )
                }
                if self.run_ids is not None
                else {row[0] for row in source.execute("SELECT product_id FROM products")}
            )
            generations = {
                row[0]
                for row in source.execute(
                    f"SELECT generation_id FROM ingest_runs WHERE id IN ({marks})"
                    if self.run_ids is not None
                    else "SELECT generation_id FROM ingest_runs",
                    self.run_ids or [],
                )
            }

        def depends(match, rows):
            if self.run_ids is None:
                return True
            if self.dataset == "flyers":
                return match["item_key"] in keys or any(
                    row.get("source_flyer_id") in flyer_ids
                    or (row.get("source_flyer_id"), row.get("source_item_id")) in source_pairs
                    for row in rows
                )
            if match.get("product_id") in products:
                return True
            for row in rows:
                payload = json.loads(row["payload"])
                if (
                    match.get("product_id"),
                    payload.get("geography_id"),
                    payload.get("reference_month"),
                ) in observations:
                    return True
            return False

        # Stream regional payloads: a live dataset can contain hundreds of
        # thousands of them. Retain only keys, counts and deterministic hashes.
        by_key = {row["item_key"]: row for row in matches}
        comparison_counts, comparison_hashes, dependent_keys = {}, {}, set()
        for row in conn.execute("SELECT * FROM comparisons ORDER BY item_key,scope_code"):
            row = dict(row)
            key = row["item_key"]
            comparison_counts[key] = comparison_counts.get(key, 0) + 1
            comparison_hashes.setdefault(key, hashlib.sha256()).update(digest(row).encode())
            if key in by_key and depends(by_key[key], [row]):
                dependent_keys.add(key)
        selected = [row for row in matches if row["item_key"] in dependent_keys or depends(row, [])]
        selected_keys = {row["item_key"] for row in selected}
        retained_builds = {row["build_run_id"] for row in matches if row["item_key"] not in selected_keys}
        affected_builds = {row["build_run_id"] for row in selected}
        selected_archives = []
        for row in conn.execute("SELECT * FROM archived_matches ORDER BY item_key"):
            row = dict(row)
            match = json.loads(row["match_json"])
            if depends(match, json.loads(row["comparisons_json"])):
                selected_archives.append({"item_key": row["item_key"], "fingerprint": digest(row)})
                affected_builds.add(match.get("build_run_id"))
            else:
                retained_builds.add(match.get("build_run_id"))
        selected_builds = []
        for row in builds:
            related = self.run_ids is None or row["id"] in affected_builds
            if self.dataset == "statscan":
                related |= row["statscan_generation"] in generations
            elif self.run_ids is not None:
                related |= row["flyer_signature"].split(":")[0] in {str(value) for value in self.run_ids}
            if related and row["id"] not in retained_builds and not row.get("removed_at"):
                selected_builds.append(row)
        return {
            "matches": [
                {
                    "item_key": row["item_key"],
                    "fingerprint": digest(row),
                    "comparison_fingerprint": comparison_hashes[row["item_key"]].hexdigest()
                    if row["item_key"] in comparison_hashes
                    else None,
                }
                for row in selected
            ],
            "comparisons": sum(comparison_counts.get(key, 0) for key in selected_keys),
            "archives": selected_archives,
            "builds": selected_builds,
        }

    def __call__(self, source, result, apply=False):
        if not self.config.benchmark.exists():
            return result
        if not self.locked:
            self.stack.enter_context(lock(Path(str(self.config.benchmark) + ".lock"), blocking=False))
            self.locked = True
        with readonly(self.config.benchmark) as conn:
            plan = self.affected(source, conn)
        if not apply:
            self.plan = plan
            counts = {
                "items": len(plan["matches"]),
                "comparisons": plan["comparisons"],
                "archived": len(plan["archives"]),
                "entries": len(plan["builds"]),
            }
            return {
                **result,
                "fingerprint": digest([result["fingerprint"], plan]),
                "dependencies": counts,
                "historyOnly": result["historyOnly"] and not any(counts.values()),
            }
        if digest(plan) != digest(self.plan):
            raise ValueError("Related comparisons changed. Review the deletion again.")
        if not any(plan.values()):
            return result
        before = database_bytes(self.config.benchmark)
        cleanup_backup(self.config.benchmark, self.config.state / "cleanup-backups", "comparisons")
        with staging(self.config.benchmark) as conn:
            migrate(conn, Path(__file__).parent / "migrations")
            conn.executemany(
                "DELETE FROM comparisons WHERE item_key=?", [(row["item_key"],) for row in plan["matches"]]
            )
            conn.executemany(
                "DELETE FROM matches WHERE item_key=?", [(row["item_key"],) for row in plan["matches"]]
            )
            conn.executemany(
                "DELETE FROM archived_matches WHERE item_key=?",
                [(row["item_key"],) for row in plan["archives"]],
            )
            conn.executemany(
                "UPDATE build_runs SET removed_at=? WHERE id=?",
                [(now(), row["id"]) for row in plan["builds"]],
            )
            conn.commit()
            compact_connection(conn)
        after = database_bytes(self.config.benchmark)
        self.storage = {
            "storageBefore": before,
            "storageAfter": after,
            "reclaimedBytes": max(0, before - after),
        }
        return result


def remove_source(config, dataset, run_ids, expected=None):
    """One preview/confirmation covers the source and all its derived records."""
    from flyer_ingest import clear_flyer_data, remove_updates
    from grocery_pipeline.statscan.remove import remove_imports

    with ExitStack() as stack:
        cascade = SourceCascade(config, dataset, run_ids, stack)
        if dataset == "statscan":
            result = remove_imports(config, run_ids, expected, cascade=cascade)
        elif run_ids is None:
            result = clear_flyer_data(
                str(config.flyer), config.state / "cleanup-backups", expected, cascade=cascade
            )
        else:
            result = remove_updates(
                str(config.flyer), config.state / "cleanup-backups", run_ids, expected, cascade=cascade
            )
        if cascade.storage:
            for key, value in cascade.storage.items():
                result[key] = result.get(key, 0) + value
        if result.get("removed") and not result.get("compacted", True):
            from grocery_pipeline.storage_cleanup import schedule

            try:
                schedule(config)
                result["storageWarning"] = (
                    "Data deleted. Storage cleanup will retry automatically while an open reader finishes."
                )
            except OSError:
                result["storageWarning"] = (
                    "Data deleted, but automatic storage cleanup could not start. Check the server worker configuration."
                )
        return result
