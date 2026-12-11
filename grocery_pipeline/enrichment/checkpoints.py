"""Verifiable stage outputs; a failed successor never discards its predecessors."""

from pathlib import Path
import sqlite3

from grocery_pipeline.common.db import atomic_json, digest, read_json, readonly
from grocery_pipeline.enrichment.capture import image_valid
from grocery_pipeline.enrichment.extract import bundle
from grocery_pipeline.enrichment.clarification import VERSION as CLARIFICATION_VERSION
from grocery_pipeline.enrichment.application import VERSION as VALIDATION_VERSION
from grocery_pipeline.enrichment.reference import VERSION as REFERENCE_VERSION

VERSION = 1


def read(file, key):
    try:
        saved = read_json(file, {})
        value = saved.get("value")
        if saved.get("key") == key and isinstance(value, dict) and saved.get("sha256") == digest(value):
            return value
    except (ValueError, TypeError, AttributeError, OSError):
        pass
    return None


def write(file, key, value):
    atomic_json(file, {"key": key, "sha256": digest(value), "value": value})


def catalog_basis(config):
    """Catalog publication and curated rules affect references, never capture/OCR."""
    generation = None
    try:
        if config.statscan.is_file():
            with readonly(config.statscan) as db:
                row = db.execute("SELECT generation_id FROM ingest_runs ORDER BY id DESC LIMIT 1").fetchone()
                generation = row[0] if row else None
    except (OSError, sqlite3.Error):
        # An unreadable existing catalog must invalidate a previously completed reference.
        generation = "unavailable"
    seeds = read_json(config.seeds, {}) if config.seeds.is_file() else {}
    return digest([generation, seeds])


def seal(record, settings, catalog, clarification):
    record["checkpoint"] = {
        "version": VERSION,
        "settings": digest(settings),
        "catalog": catalog,
        "validation_policy": VALIDATION_VERSION,
        "reference_policy": REFERENCE_VERSION,
        "clarification": clarification,
        **({"clarification_policy": CLARIFICATION_VERSION} if clarification else {}),
    }
    record.pop("checkpoint_sha256", None)
    record["checkpoint_sha256"] = digest(record)
    return record


def complete(record, item, settings, catalog, clarification, directory):
    """Only current, intact terminal records may bypass processing/application."""
    try:
        checksum = record.get("checkpoint_sha256")
        if checksum != digest({k: v for k, v in record.items() if k != "checkpoint_sha256"}):
            return False
        if record.get("fingerprint") != item["fingerprint"] or record.get("checkpoint") != {
            "version": VERSION,
            "settings": digest(settings),
            "catalog": catalog,
            "validation_policy": VALIDATION_VERSION,
            "reference_policy": REFERENCE_VERSION,
            "clarification": clarification,
            **({"clarification_policy": CLARIFICATION_VERSION} if clarification else {}),
        }:
            return False
        if record.get("status") not in {"checks_passed", "needs_review"} or record.get("retryable"):
            return False
        extraction_key = record["extraction_key"]
        if (
            not isinstance(extraction_key, str)
            or len(extraction_key) != 64
            or any(c not in "0123456789abcdef" for c in extraction_key)
        ):
            return False
        extraction = read_json(Path(directory) / "cache" / (extraction_key + ".json"), {})
        if (
            extraction.get("sha256") != record.get("extraction_sha256")
            or read(Path(directory) / "cache" / (extraction_key + ".json"), extraction_key) is None
        ):
            return False
        evidence = record["evidence"]
        run = evidence["capture_run"]
        import uuid

        if str(uuid.UUID(run)) != run:
            return False
        root = Path(directory) / "captures" / run
        manifest = read_json(root / "manifest.json", {})
        captured = next(it for it in manifest.get("items", []) if it["key"] == item["key"])
        return (
            captured["fingerprint"] == item["fingerprint"]
            and captured.get("status") == "captured"
            and captured.get("review", {}).get("decision") != "rejected"
            and evidence.get("screenshots") == bundle(captured)
            and image_valid(root, captured)
        )
    except (ValueError, KeyError, TypeError, StopIteration, OSError):
        return False
