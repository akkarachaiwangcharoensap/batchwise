"""Protected recovery preparation; all writes run in a separate Python process."""

import hashlib
import json
import re
import sys

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, digest, lock, now, read_json
from grocery_pipeline.enrichment.capture import source_inventory
from grocery_pipeline.enrichment.clarification import (
    VERSION as CLARIFICATION_VERSION,
    validate_labels,
    reference_query,
)
from grocery_pipeline.enrichment.application import VERSION as VALIDATION_VERSION
from grocery_pipeline.enrichment.reference import VERSION as REFERENCE_VERSION
from grocery_pipeline.enrichment.history import identity
from grocery_pipeline.enrichment.extract import current_review_notes

HASH = re.compile(r"[a-f0-9]{64}")


class RecoveryConflict(ValueError):
    pass


def fresh_snapshot(item):
    return digest(["fresh-clarification", item["fingerprint"]])


def saved_clarifications(config, item=None):
    """Latest user revision per unchanged offer, including drafts saved in older snapshots."""
    root = config.state / "enrichment"
    filename = (item["key"] if item else "*") + ".json"
    item_id = str(item["item_id"]) if item else "*"
    result = {}
    for folder in ("*", f"item-runs/{item_id}/*", f"item-runs/{item_id}/pending-clarifications/*"):
        for path in root.glob(f"{folder}/clarifications/{filename}"):
            draft = read_json(path)
            fingerprint = draft["source_fingerprint"]
            if fingerprint not in result or draft["at"] > result[fingerprint]["at"]:
                result[fingerprint] = draft
    return result


def root_for(config, scope, item_id):
    if scope not in {"weekly", "item"} or type(item_id) is not int or item_id < 1:
        raise ValueError("Invalid analysis recovery scope.")
    root = config.state / "enrichment"
    return root / "item-runs" / str(item_id) if scope == "item" else root


def locate(config, item_id, scope=None, snapshot=None):
    rows = source_inventory(config.flyer, [item_id])
    if len(rows) != 1:
        raise RecoveryConflict("This offer is no longer available. Reload before retrying.")
    item = rows[0]
    clarification = saved_clarifications(config, item).get(item["fingerprint"], {})
    choices = []
    for kind in [scope] if scope is not None else ["item", "weekly"]:
        root = root_for(config, kind, item_id)
        latest = read_json(root / "latest.json", {}).get("snapshot", "")
        if not isinstance(latest, str) or not HASH.fullmatch(latest):
            continue
        if snapshot is not None and snapshot != latest:
            continue
        directory = root / latest
        report = read_json(directory / "report.json", {})
        record = read_json(directory / "items" / (item["key"] + ".json"), {})
        if not record:
            record = next((value for value in report.get("items", []) if value.get("item_id") == item_id), {})
        if record.get("fingerprint") != item["fingerprint"]:
            continue
        choices.append(
            (record.get("processed_at", ""), kind, latest, directory, report, record, clarification)
        )
    if not choices:
        if scope in {None, "item"} and snapshot in {None, fresh_snapshot(item)}:
            key = identity(item)
            audit = read_json(
                config.state
                / "enrichment"
                / "item-history"
                / (hashlib.sha256(key.encode()).hexdigest() + ".json"),
                {},
            )
            if (
                audit.get("identity") == key
                and audit.get("source_hash") == item["content_hash"]
                and audit.get("source_price") == item["price"]
                and audit.get("result", {}).get("status") in {"checks_passed", "needs_review", "failed"}
            ):
                from grocery_pipeline.enrichment.weekly import analysis_exclusion

                if analysis_exclusion(config, item):
                    raise RecoveryConflict(
                        "This offer is no longer eligible for analysis. Use Edit item to correct it directly."
                    )
                fresh = fresh_snapshot(item)
                directory = root_for(config, "item", item_id) / "pending-clarifications" / fresh
                return item, "item", fresh, directory, {}, {"status": "ready", "fresh": True}, clarification
        raise RecoveryConflict("No current saved analysis exists for this offer. Start a fresh analysis.")
    _at, scope, snapshot, directory, report, record, clarification = max(choices, key=lambda value: value[0])
    return item, scope, snapshot, directory, report, record, clarification


def manual_context(config, item):
    entry = read_json(config.state / "product-details.json", {}).get("offers", {}).get(identity(item), {})
    fields = entry.get("manual", {}) if entry.get("source_hash") == item["content_hash"] else {}
    context = {
        key: value
        for key, value in fields.items()
        if key in {"name", "brand", "description", "quantity", "price", "category"}
    }
    from grocery_pipeline.product_details import source_row, seed_entry
    import sqlite3

    try:
        row = source_row(config, item["item_id"])
        if row:
            for field, key in (("price", row["price_key"]), ("category", row["key"])):
                seed = seed_entry(field, key)
                if seed and entry.get("replaced", {}).get(field) != seed:
                    context[field] = seed[field]
    except sqlite3.OperationalError:
        # Minimal legacy source schemas have no editable product details.
        pass
    return context


def inspect(config, item_id, scope=None, snapshot=None):
    item, scope, snapshot, _directory, _report, record, clarification = locate(
        config, item_id, scope, snapshot
    )
    applied = record.get("application", {})
    current = (
        bool(clarification.get("revision"))
        and record.get("clarification", {}).get("revision") == clarification["revision"]
        and record.get("checkpoint", {}).get("clarification_policy") == CLARIFICATION_VERSION
        and record.get("checkpoint", {}).get("validation_policy") == VALIDATION_VERSION
        and record.get("checkpoint", {}).get("reference_policy") == REFERENCE_VERSION
    )
    applied_fields = (
        list(
            dict.fromkeys(
                [change["field"] for change in applied.get("changes", [])] + applied.get("confirmed", [])
            )
        )
        if current
        else []
    )
    complete = current and record.get("stages", {}).get("application") == "done"
    updates = record.get("clarified_updates", {})
    review = current_review_notes(list(dict.fromkeys(record.get("issues", []) + applied.get("review", []))))
    requested_reference = reference_query(clarification.get("text", ""))
    if complete and clarification.get("text") and not updates and not requested_reference:
        review.append(
            "No clear product detail was found. Describe one product, such as “Navel oranges”, or include one price and package size or pricing unit."
        )
    return {
        "scope": scope,
        "snapshot": snapshot,
        "item_id": item_id,
        "key": identity(item),
        "status": record["status"],
        **({"fresh": True} if record.get("fresh") else {}),
        "phase": record.get("phase"),
        "reason": record.get("reason"),
        "revision": clarification.get("revision", ""),
        "clarification": clarification.get("text", ""),
        "applied_fields": applied_fields,
        "clarified_fields": [field for field in applied_fields if field in updates],
        "review": review,
        "clarification_applied": complete,
        "reference_query": requested_reference,
    }


def prepare(config, request):
    allowed = {"action", "item_id", "key", "scope", "snapshot", "revision", "clarification"}
    if set(request) != allowed or request["action"] != "retry":
        raise ValueError("Invalid analysis recovery request.")
    if not isinstance(request["snapshot"], str) or not HASH.fullmatch(request["snapshot"]):
        raise ValueError("Invalid saved analysis.")
    text = request["clarification"]
    if not isinstance(text, str) or len(text) > 2000:
        raise ValueError("Clarification must be at most 2,000 characters.")
    validate_labels(text)
    root_for(config, request["scope"], request["item_id"])
    with lock(config.state / "enrichment" / "weekly.lock", blocking=False):
        item, scope, snapshot, directory, report, record, previous = locate(
            config, request["item_id"], request["scope"], request["snapshot"]
        )
        if record.get("fresh"):
            if not text.strip():
                raise RecoveryConflict("Enter the corrected offer text before starting analysis.")
            if locate(config, item["item_id"])[2] != snapshot:
                raise RecoveryConflict("A newer analysis is available. Reload before saving.")
        if request["key"] != identity(item) or request["revision"] != previous.get("revision", ""):
            raise RecoveryConflict("This offer or clarification changed. Reload before saving.")
        from grocery_pipeline.enrichment.weekly import analysis_exclusion, ANALYSIS_CATEGORIES

        categories = frozenset(report.get("selection", {}).get("categories", ANALYSIS_CATEGORIES))
        if analysis_exclusion(config, item, allowed_categories=categories):
            raise RecoveryConflict(
                "This offer is outside the saved analysis selection or is no longer active."
            )
        manual = manual_context(config, item)
        text = text.strip()
        revision = digest([item["fingerprint"], text, manual]) if text or manual else ""
        if revision != previous.get("revision", ""):
            saved = {
                "revision": revision,
                "text": text,
                "manual": manual,
                "at": now(),
                "source_fingerprint": item["fingerprint"],
            }
            if revision:
                history_file = directory / "clarifications" / "history" / (revision + ".json")
                if not history_file.exists():
                    atomic_json(history_file, saved)
            atomic_json(directory / "clarifications" / (item["key"] + ".json"), saved)
        return {
            "scope": scope,
            "snapshot": snapshot,
            "item_id": item["item_id"],
            "revision": revision,
            **({"fresh": True} if record.get("fresh") else {}),
        }


def main():
    saved = False
    try:
        raw = sys.stdin.read(8193)
        if len(raw) > 8192:
            raise ValueError("The analysis clarification is too large.")
        request = json.loads(raw)
        config = Config.env()
        if request.get("action") == "inspect":
            result = {
                "recovery": inspect(config, request["item_id"], request.get("scope"), request.get("snapshot"))
            }
        elif request.get("action") == "match_reference":
            from grocery_pipeline.enrichment.reference import clarification_match

            result = {"reference_match": clarification_match(config, request["query"], request["offer"])}
        else:
            recovery = prepare(config, request)
            saved = True
            from grocery_pipeline.jobs import enqueue

            item = source_inventory(config.flyer, [request["item_id"]])[0]
            job = enqueue(
                config,
                "enrichment",
                analysis_action="restart" if recovery.get("fresh") else "resume",
                analysis_recovery=recovery,
                **(
                    {"item_id": item["item_id"], "item_key": identity(item)}
                    if recovery["scope"] == "item"
                    else {}
                ),
            )
            result = {"job": job, "saved": True, "submission_revision": recovery["revision"]}
    except RecoveryConflict as error:
        result = {"status": 409, "error": str(error), "saved": saved}
    except (ValueError, TypeError, KeyError) as error:
        result = {
            "status": 409 if saved else 400,
            "error": "Clarification saved, but analysis could not be queued. Retry after other analysis has stopped."
            if saved
            else str(error)
            if isinstance(error, ValueError)
            else "Invalid recovery request.",
            "saved": saved,
        }
    except Exception:
        result = {
            "status": 409 if saved else 503,
            "saved": saved,
            "error": "Clarification saved. Retry when the other analysis has stopped."
            if saved
            else "Recovery is unavailable. Wait for analysis to stop, then reload.",
        }
    print(json.dumps(result))


if __name__ == "__main__":
    main()
