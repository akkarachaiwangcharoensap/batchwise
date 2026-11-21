"""Build denormalized snapshots from consistent source reads, then publish atomically."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import uuid
import sqlite3
from typing import Callable
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.identity import IDENTITIES
from grocery_pipeline.common.db import digest, migrate, now, readonly, staging
from grocery_pipeline.common.geography import province, PROVINCES
from grocery_pipeline.matcher.score import choose, safe_quantity, NON_FOOD
from grocery_pipeline.matcher.evaluate import golden_report
from grocery_pipeline.matcher.compare import compare

VERSION = "1.3.1"
SIGNATURE_SQL = """SELECT (SELECT COALESCE(MAX(id),0) FROM fetch_runs)||':'||COUNT(*)||':'||COALESCE(MAX(updated_at),'')||':'||COALESCE(SUM(last_seen_run_id),0)||':'||COALESCE(SUM(id),0) FROM items"""


def signature(conn: sqlite3.Connection) -> str:
    return str(conn.execute(SIGNATURE_SQL).fetchone()[0])


def seeds(config: Config, product_ids: set[str]) -> dict:
    value = json.loads(config.seeds.read_text())
    selectors = set()
    for override in value.get("overrides", []):
        if override.get("kind") not in ["force_match", "force_no_match"] or not override.get("reason"):
            raise ValueError("Overrides need kind and reason")
        selector = tuple(
            (key, str(override[key]).casefold() if key == "name" else override[key])
            for key in ["item_key", "source_item_id", "name"]
            if key in override
        )
        if len(selector) != 1 or selector in selectors:
            raise ValueError("Overrides need one unique selector")
        selectors.add(selector)
        if override["kind"] == "force_match" and str(override.get("product_id")) not in product_ids:
            raise ValueError("Override references an unknown product")
        if "product_id" in override:
            override["product_id"] = str(override["product_id"])
    return {**value, "identity_rules": IDENTITIES}


def rebuild(config: Config, progress: Callable[[str], None] = lambda _: None) -> dict:
    progress("matching")
    with readonly(config.flyer) as flyers, readonly(config.statscan) as stats:
        flyers.execute("BEGIN")
        stats.execute("BEGIN")
        source_signature = signature(flyers)
        source_row = stats.execute("SELECT * FROM ingest_runs ORDER BY id DESC LIMIT 1").fetchone()
        if source_row is None or stats.execute("SELECT 1 FROM prices LIMIT 1").fetchone() is None:
            return {
                "message": "No monthly averages loaded. Refresh monthly averages before matching.",
                "changed": False,
            }
        source = dict(source_row)
        products = [dict(r) for r in stats.execute("SELECT * FROM products")]
        by_id = {r["product_id"]: r for r in products}
        seed = seeds(config, set(by_id))
        seed_hash = digest(seed)
        config_hash = digest([config.near, config.max_age, config.retention])
        golden = golden_report(seed)
        if config.benchmark.exists():
            with readonly(config.benchmark) as old:
                previous = old.execute("SELECT * FROM build_runs ORDER BY id DESC LIMIT 1").fetchone()
                if (
                    previous
                    and not dict(previous).get("removed_at")
                    and (
                        previous["flyer_signature"],
                        previous["statscan_generation"],
                        previous["matcher_version"],
                        previous["config_hash"],
                        previous["seed_hash"],
                    )
                    == (source_signature, source["generation_id"], VERSION, config_hash, seed_hash)
                ):
                    return {
                        "message": "Matches already up to date",
                        "changed": False,
                        "generation": previous["generation_id"],
                    }
        locations = {}
        for r in flyers.execute(
            "SELECT fl.flyer_id,l.postal_code FROM flyer_locations fl JOIN locations l ON l.id=fl.location_id"
        ):
            locations.setdefault(r[0], set()).add(province(r[1]))
        cutoff = (datetime.now(timezone.utc) - timedelta(days=config.retention)).strftime("%Y-%m-%d %H:%M:%S")
        items = [
            dict(r)
            for r in flyers.execute(
                """SELECT i.*,f.source_flyer_id, f.valid_from AS flyer_from, f.valid_to AS flyer_to,
                 COALESCE(i.valid_from,f.valid_from) AS effective_from, COALESCE(i.valid_to,f.valid_to) AS effective_to
                 FROM items i JOIN flyers f ON f.id=i.flyer_id WHERE COALESCE(i.valid_to,f.valid_to,'9999')>=?""",
                (cutoff,),
            )
        ]
        # Preload monthly observations once; no N+1 price lookups during comparison.
        prices = {}
        geo_scopes = {"CA", *PROVINCES.values()}
        for r in stats.execute(
            "SELECT p.*,g.original_label AS geography,g.kind,g.province_code FROM prices p JOIN geographies g USING(geography_id) WHERE g.kind!='city' ORDER BY ref_month DESC"
        ):
            row = dict(r)
            scope = row["province_code"]
            geo_scopes.add(scope)
            prices.setdefault((row["product_id"], scope), []).append(row)
        built = now()
        generation = str(uuid.uuid4())
        matched = comparable = reused = 0
        current_items = current_matched = current_comparable = eligible_items = eligible_matched = 0
        built_sql = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        with staging(config.benchmark) as conn:
            migrate(conn, Path(__file__).parent / "migrations")
            old_matches = {r["item_key"]: dict(r) for r in conn.execute("SELECT * FROM matches")}
            incoming_keys = {
                digest(["v1", it["source_flyer_id"], it["source_item_id"], it["flyer_from"], it["flyer_to"]])
                for it in items
            }
            for key, old in old_matches.items():
                if key not in incoming_keys:
                    snapshots = [
                        dict(r) for r in conn.execute("SELECT * FROM comparisons WHERE item_key=?", (key,))
                    ]
                    conn.execute(
                        "INSERT OR IGNORE INTO archived_matches VALUES(?,?,?,?,?)",
                        (key, built, old["expires_at"], json.dumps(old), json.dumps(snapshots)),
                    )
            for key in incoming_keys:
                conn.execute("DELETE FROM archived_matches WHERE item_key=?", (key,))
            conn.execute(
                "DELETE FROM archived_matches WHERE missing_since<? OR (expires_at IS NOT NULL AND expires_at<?)",
                (cutoff, cutoff),
            )
            # Remove derived rows only; seeds are reloaded from their tracked source.
            conn.execute("DELETE FROM comparisons")
            conn.execute("DELETE FROM matches")
            conn.execute("DELETE FROM curated_overrides")
            conn.executemany(
                "INSERT INTO curated_overrides VALUES(?,?,?)",
                [(n, json.dumps(v), seed_hash) for n, v in enumerate(seed.get("overrides", []))],
            )
            run = conn.execute(
                "INSERT INTO build_runs(started_at,finished_at,generation_id,flyer_signature,statscan_generation,matcher_version,config_hash,seed_hash,rows_read,matched,comparable,coverage,reused) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    built,
                    built,
                    generation,
                    source_signature,
                    source["generation_id"],
                    VERSION,
                    config_hash,
                    seed_hash,
                    len(items),
                    0,
                    0,
                    0.0,
                    0,
                ),
            ).lastrowid
            for item in items:
                key = digest(
                    [
                        "v1",
                        item["source_flyer_id"],
                        item["source_item_id"],
                        item["flyer_from"],
                        item["flyer_to"],
                    ]
                )
                item["item_key"] = key
                fingerprint = digest(
                    [
                        item,
                        source["generation_id"],
                        VERSION,
                        seed_hash,
                        config_hash,
                        sorted(locations.get(item["flyer_id"], [])),
                    ]
                )
                old = old_matches.get(key)
                if old and old["input_hash"] == fingerprint:
                    decision = {
                        "product_id": old["product_id"],
                        "score": old["score"],
                        "confidence": old["confidence"],
                        "method": old["method"],
                        "tokens": json.loads(old["tokens_json"]),
                        "explanation": old["explanation"],
                    }
                    reused += 1
                else:
                    decision = choose(item, products, seed)
                product = by_id.get(decision["product_id"])
                matched += bool(product)
                is_current = (not item["effective_from"] or item["effective_from"] <= built_sql) and (
                    not item["effective_to"] or item["effective_to"] >= built_sql
                )
                eligible = is_current and item["category"] not in NON_FOOD and safe_quantity(item) is None
                current_items += bool(is_current)
                current_matched += bool(is_current and product)
                eligible_items += bool(eligible)
                eligible_matched += bool(eligible and product)
                conn.execute(
                    "INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        key,
                        item["id"],
                        item["source_item_id"],
                        fingerprint,
                        decision["product_id"],
                        decision["method"],
                        decision["score"],
                        decision["confidence"],
                        json.dumps(decision["tokens"]),
                        decision["explanation"],
                        VERSION,
                        old["first_matched_at"] if old else built,
                        built,
                        item["effective_to"],
                        run,
                    ),
                )
                scopes = locations.get(item["flyer_id"], set())
                default = next(iter(scopes)) if len(scopes) == 1 else "CA"
                comparisons = []
                # Never use a monthly benchmark that postdates the flyer start.
                month = min(source["latest_month"], (item.get("effective_from") or built)[:7])
                for scope in sorted(geo_scopes | {"DEFAULT"}):
                    desired = default if scope == "DEFAULT" else scope
                    observation = None
                    if product:
                        for actual in dict.fromkeys([desired, "CA"]):
                            observation = next(
                                (
                                    r
                                    for r in prices.get((product["product_id"], actual), [])
                                    if r["ref_month"] == month and r["comparable"]
                                ),
                                None,
                            )
                            if observation:
                                break
                    comparison = compare(item, decision, product, observation, config)
                    comparison.update(
                        requested_scope=desired,
                        fallback=bool(observation and observation["province_code"] != desired),
                        generation=generation,
                    )
                    safe = (
                        comparison["status"] in ["below_benchmark", "near_benchmark", "above_benchmark"]
                        and comparison["confidence"] == "high"
                        and not comparison["stale"]
                        and not comparison["conditional"]
                        and "E" not in comparison["quality_flags"]
                    )
                    if scope == "DEFAULT":
                        current_comparable += bool(
                            is_current and comparison["percent_difference"] is not None
                        )
                        comparable += comparison["status"] in [
                            "below_benchmark",
                            "near_benchmark",
                            "above_benchmark",
                        ]
                    comparisons.append(
                        (
                            key,
                            item["id"],
                            scope,
                            item["content_hash"],
                            item["category"],
                            item["storage"],
                            item["calc_unit"],
                            item["calc_unit_price"],
                            item["effective_from"],
                            item["effective_to"],
                            comparison["status"],
                            comparison["confidence"],
                            comparison["percent_difference"],
                            int(safe),
                            json.dumps(comparison),
                            item["category_confidence"],
                            item["source_flyer_id"],
                            item["source_item_id"],
                        )
                    )
                conn.executemany(
                    "INSERT INTO comparisons VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", comparisons
                )
            conn.execute(
                "UPDATE build_runs SET finished_at=?,matched=?,comparable=?,coverage=?,reused=? WHERE id=?",
                (now(), matched, comparable, matched / max(len(items), 1), reused, run),
            )
            conn.execute(
                "UPDATE build_runs SET current_items=?,current_matched=?,current_comparable=?,eligible_items=?,eligible_matched=?,golden_precision=?,golden_size=? WHERE id=?",
                (
                    current_items,
                    current_matched,
                    current_comparable,
                    eligible_items,
                    eligible_matched,
                    golden["precision"] if golden else None,
                    golden["size"] if golden else None,
                    run,
                ),
            )
            # Detect concurrent source changes via a new connection, outside the pinned read snapshot.
            with readonly(config.flyer) as latest_flyers, readonly(config.statscan) as latest_stats:
                if (
                    signature(latest_flyers) != source_signature
                    or latest_stats.execute(
                        "SELECT generation_id FROM ingest_runs ORDER BY id DESC LIMIT 1"
                    ).fetchone()[0]
                    != source["generation_id"]
                ):
                    raise ValueError("Source changed during matching; rerun matching")
    return {
        "message": f"Matched {matched:,}/{len(items):,} items; {comparable:,} comparable",
        "changed": True,
        "matched": matched,
        "total": len(items),
        "comparable": comparable,
        "coverage": matched / max(len(items), 1),
        "reused": reused,
        "current_items": current_items,
        "current_matched": current_matched,
        "current_comparable": current_comparable,
        "eligible_items": eligible_items,
        "eligible_matched": eligible_matched,
        "golden": golden,
        "generation": generation,
    }
