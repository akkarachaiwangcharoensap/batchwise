"""Atomic, idempotent StatCan publication with retained monthly history."""

from __future__ import annotations

from email.utils import parsedate_to_datetime
from pathlib import Path
import sqlite3
import uuid
from typing import Callable
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import migrate, now, readonly, staging
from grocery_pipeline.common.geography import geography
from grocery_pipeline.statscan.fetch import fetch, save_check
from grocery_pipeline.statscan.parse import parse
from grocery_pipeline.statscan.validate import validate, numeric, ALLOWED_FLAGS
from grocery_pipeline.statscan.normalize import unit_basis, display_name

VERSION = "1.0.0"


def source_loaded(config: Config) -> bool:
    """An existing file alone is not a published monthly source."""
    if not config.statscan.exists():
        return False
    try:
        with readonly(config.statscan) as conn:
            return (
                conn.execute(
                    """SELECT 1 FROM ingest_runs WHERE status='ok' AND EXISTS (
                SELECT 1 FROM prices p JOIN products USING(product_id)
                JOIN geographies USING(geography_id)) LIMIT 1"""
                ).fetchone()
                is not None
            )
    except sqlite3.Error:
        return False


def refresh(
    config: Config,
    force: bool = False,
    replay: Path | None = None,
    progress: Callable[[str], None] = lambda _: None,
) -> dict:
    from flyer_ingest import categorize

    started = now()
    progress("checking")
    previous = None
    if config.statscan.exists():
        with readonly(config.statscan) as old:
            # A zero-table SQLite file can be initialized additively. Other
            # incompatible/corrupt sources must fail without replacing them.
            tables = {row[0] for row in old.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if tables:
                row = old.execute("SELECT * FROM ingest_runs ORDER BY id DESC LIMIT 1").fetchone()
                previous = dict(row) if row and source_loaded(config) else None
    progress("downloading")
    # A cached 304 response cannot initialize an absent/empty observation set.
    result = fetch(config, force or previous is None, replay)
    if result["unchanged"] and previous and previous["pipeline_version"] == VERSION:
        save_check(config, result)
        return {"message": "Already up to date", "changed": False, "generation": previous["generation_id"]}
    progress("validating")
    rows, notes = parse(Path(result["path"]))
    latest, rejected = validate(rows, config, previous)
    generation = str(uuid.uuid4())
    release = (
        parsedate_to_datetime(result["last_modified"]).date().isoformat()
        if result.get("last_modified")
        else None
    )
    progress("loading")
    with staging(config.statscan) as conn:
        migrate(conn, Path(__file__).parent / "migrations")
        run = conn.execute(
            """INSERT INTO ingest_runs(started_at,finished_at,status,source_url,release_date,etag,last_modified,
            source_sha256,pipeline_version,rows_read,rows_inserted,rows_updated,rows_rejected,latest_month,generation_id)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                started,
                now(),
                "ok",
                config.source,
                release,
                result.get("etag"),
                result.get("last_modified"),
                result["sha256"],
                VERSION,
                len(rows),
                0,
                0,
                rejected,
                latest,
                generation,
            ),
        ).lastrowid
        products = {}
        geos = {}
        values = []
        inserted = updated = 0
        for row in rows:
            gid, pid = row["COORDINATE"].split(".")
            if pid not in notes:
                raise ValueError(f"Product {pid} absent from metadata")
            unit, quantity, source_unit = unit_basis(row["Products"])
            if pid not in products:
                label = display_name(row["Products"])
                category = categorize(label, "", "", "")
                products[pid] = (
                    pid,
                    row["Products"],
                    label,
                    source_unit,
                    quantity,
                    unit,
                    category["category"],
                    category["category_confidence"],
                    f"keyword: {category['category_rule'] or 'none'}",
                    label.lower(),
                    notes[pid],
                )
            if gid not in geos:
                kind, province = geography(row["GEO"])
                geos[gid] = (gid, row["DGUID"], row["GEO"], kind, province)
            try:
                value = numeric(row)
            except ValueError:
                value = None
            usable = (
                value is not None
                and quantity is not None
                and all(row[k] in ALLOWED_FLAGS for k in ["STATUS", "SYMBOL"])
                and not row["TERMINATED"]
            )
            normalized = value / quantity if usable else None
            reason = "" if usable else "Missing, flagged, invalid price or unknown unit"
            old = conn.execute(
                "SELECT value,status,symbol,terminated,canonical_price FROM prices WHERE product_id=? AND geography_id=? AND ref_month=?",
                (pid, gid, row["REF_DATE"]),
            ).fetchone()
            if old is None:
                inserted += 1
            elif tuple(old) != (value, row["STATUS"], row["SYMBOL"], row["TERMINATED"], normalized):
                updated += 1
            values.append(
                (
                    pid,
                    gid,
                    row["REF_DATE"],
                    value,
                    normalized,
                    row["UOM"],
                    row["UOM_ID"],
                    row["SCALAR_FACTOR"],
                    row["SCALAR_ID"],
                    row["STATUS"],
                    row["SYMBOL"],
                    row["TERMINATED"],
                    row["DECIMALS"],
                    row["VECTOR"],
                    row["COORDINATE"],
                    int(usable),
                    reason,
                    run,
                )
            )
        conn.executemany(
            "INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET original_label=excluded.original_label,display_name=excluded.display_name,source_unit=excluded.source_unit,unit_quantity=excluded.unit_quantity,canonical_unit=excluded.canonical_unit,category=excluded.category,category_confidence=excluded.category_confidence,category_basis=excluded.category_basis,normalized_tokens=excluded.normalized_tokens,member_notes=excluded.member_notes",
            products.values(),
        )
        conn.executemany(
            "INSERT INTO geographies VALUES(?,?,?,?,?) ON CONFLICT(geography_id) DO UPDATE SET dguid=excluded.dguid,original_label=excluded.original_label,kind=excluded.kind,province_code=excluded.province_code",
            geos.values(),
        )
        # Update, rather than delete, source observations; history absent in a later release remains available.
        conn.executemany(
            """INSERT INTO prices VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(product_id,geography_id,ref_month) DO UPDATE SET
            value=excluded.value,canonical_price=excluded.canonical_price,status=excluded.status,symbol=excluded.symbol,
            terminated=excluded.terminated,comparable=excluded.comparable,reason=excluded.reason,ingest_run_id=excluded.ingest_run_id,
            vector=excluded.vector,coordinate=excluded.coordinate,uom=excluded.uom,uom_id=excluded.uom_id,
            scalar_factor=excluded.scalar_factor,scalar_id=excluded.scalar_id,decimals=excluded.decimals""",
            values,
        )
        conn.execute(
            "UPDATE ingest_runs SET rows_inserted=?,rows_updated=?,finished_at=? WHERE id=?",
            (inserted, updated, now(), run),
        )
        try:
            conn.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS product_search USING fts5(product_id UNINDEXED,tokens)"
            )
            conn.execute("DELETE FROM product_search")
            conn.executemany(
                "INSERT INTO product_search VALUES(?,?)", [(p[0], p[9]) for p in products.values()]
            )
        except __import__("sqlite3").OperationalError:
            conn.execute("CREATE INDEX IF NOT EXISTS products_tokens ON products(normalized_tokens)")
    save_check(config, result)
    return {
        "message": f"Loaded {latest}: {inserted:,} new, {updated:,} revised rows",
        "changed": True,
        "generation": generation,
        "rows": len(rows),
        "inserted": inserted,
        "updated": updated,
    }
