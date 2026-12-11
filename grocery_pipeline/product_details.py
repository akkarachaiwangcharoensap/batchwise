"""Atomic shared offer corrections and their user-visible change history."""

from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from uuid import uuid4

from grocery_pipeline.categories import KEY_SQL as CATEGORY_KEY_SQL, CategoryConflict
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, read_json, readonly
from grocery_pipeline.common.units import UNITS, UNIT_NAME
from grocery_pipeline.prices import KEY_SQL as PRICE_KEY_SQL, valid_price

MAX_BYTES = 10_000_000
TEXT_LIMITS = {"name": 300, "brand": 300, "description": 2000}
AMOUNT = r"(?:\d{1,6}(?:[.,]\d{1,4})?)"
UNIT = r"(?:kg|g|lbs?|oz|ml|l|ea|each|ct|count|pcs?|pieces?|dozen)"
QUANTITY = re.compile(rf"(?:(?P<amount>{AMOUNT})\s*)?(?P<unit>{UNIT})", re.I)
EVENT_ID = re.compile(r"(?:[a-f0-9]{32}|(?:price|category)-[a-f0-9]{64})")
TIMESTAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)")


def quantity(text: str, mode: str) -> dict:
    match = QUANTITY.fullmatch(text.strip()) if isinstance(text, str) and len(text) <= 32 else None
    if not match or mode not in {"package", "rate"}:
        raise ValueError("Enter one explicit size or pricing unit, such as 500 g or 1 lb.")
    unit = match["unit"].lower()
    number = match["amount"]
    if not number and mode != "rate" and unit != "dozen":
        raise ValueError("Enter the number and unit for the package size.")
    amount = float((number or "1").replace(",", "."))
    if unit in UNITS:
        dimension, factor = UNITS[unit]
    else:
        dimension, factor = "count", 12 if unit == "dozen" else 1
        if not amount.is_integer():
            raise ValueError("Enter a whole number for an item count.")
    if not 0 < amount <= 100000:
        raise ValueError("The quantity is outside the supported range.")
    label = {"ml": "mL", "l": "L", "ea": "each", "lbs": "lb"}.get(unit, unit)
    return {
        "text": f"{format(amount, '.4f').rstrip('0').rstrip('.')} {label}",
        "mode": mode,
        "unit": UNIT_NAME[dimension],
        "divisor": amount * factor / (1 if dimension == "count" else 100),
    }


def storage(config: Config) -> Path:
    return config.state / "product-details.json"


def correction_seed(field: str) -> Path:
    filename = "item-categories.json" if field == "category" else "item-prices.json"
    return Path(os.environ.get(f"FLYER_{field.upper()}_OVERRIDES", f"data/curated/{filename}")).resolve()


def seed_entry(field: str, key: str) -> dict | None:
    file = correction_seed(field)
    if file.exists() and file.stat().st_size > MAX_BYTES:
        raise ValueError("Correction storage is full.")
    return next((entry for entry in read_json(file, {}).get("entries", []) if entry["key"] == key), None)


def seed_superseded(config: Config, field: str, seed: dict | None, category_key: str, source_hash) -> bool:
    file = storage(config)
    if not seed or not file.exists():
        return False
    if file.stat().st_size > MAX_BYTES:
        raise ValueError("Product correction storage is full.")
    entry = read_json(file, {}).get("offers", {}).get(category_key, {})
    return entry.get("source_hash") == source_hash and entry.get("replaced", {}).get(field) == seed


def analysis_field(config: Config, field: str, category_key: str, source_hash):
    file = storage(config)
    if not file.exists():
        return None
    if file.stat().st_size > MAX_BYTES:
        raise ValueError("Product correction storage is full.")
    entry = read_json(file, {}).get("offers", {}).get(category_key, {})
    return entry.get("ai", {}).get(field) if entry.get("source_hash") == source_hash else None


def replacement_start(config: Config, item_id: int) -> dict | None:
    """Persist the explicit replacement boundary; resume must not move it forward."""
    try:
        with edit_storage(config, item_id) as (row, entry):
            return {
                "revision": entry["revision"],
                "price": seed_entry("price", row["price_key"]),
                "category": seed_entry("category", row["key"]),
            }
    except sqlite3.OperationalError:
        # Old/minimal source schemas can still be inspected but cannot be edited.
        return None


def source_row(config: Config, item_id: int) -> dict | None:
    with readonly(config.flyer) as db:
        row = db.execute(
            f"""SELECT {CATEGORY_KEY_SQL} AS key, {PRICE_KEY_SQL} AS price_key,
                i.content_hash, i.name, i.brand, i.description, i.price, i.calc_unit_price,
                i.category, i.category_confidence, i.storage, i.source_item_id,
                i.calc_unit, i.calc_basis, i.pre_price_text, i.post_price_text, i.sale_story
                FROM items i JOIN flyers f ON f.id=i.flyer_id
                JOIN merchants m ON m.id=f.merchant_id WHERE i.id=?""",
            (item_id,),
        ).fetchone()
        return dict(row) if row else None


def matches(entry: dict, row: dict) -> bool:
    return entry.get("price_key") == row["price_key"] and entry.get("source_hash") == row["content_hash"]


def analysis_price(config: Config, row):
    """Baseline for a manual price event when an analysis filled a missing price."""
    try:
        file = storage(config)
        if not file.exists() or file.stat().st_size > MAX_BYTES:
            return None
        entry = read_json(file, {}).get("offers", {}).get(row["category_key"], {})
        if entry.get("price_key") != row["key"] or entry.get("source_hash") != row["content_hash"]:
            return None
        price = entry.get("ai", {}).get("price")
        return price if valid_price(price) else None
    except (OSError, AttributeError, ValueError):
        return None


@contextmanager
def edit_storage(config: Config, item_id: int):
    file = storage(config)
    # Ingest uses the flyer lock. Keep the source check and overlay publication
    # in the same critical section without opening the source for writing.
    with lock(file.with_suffix(".lock")), lock(Path(str(config.flyer) + ".lock")):
        row = source_row(config, item_id)
        if row is None:
            raise CategoryConflict("This offer is no longer available.")
        if file.exists() and file.stat().st_size > MAX_BYTES:
            raise ValueError("Product correction storage is full.")
        data = read_json(file, {"version": 1, "offers": {}})
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("offers"), dict):
            raise ValueError("Product correction storage is invalid.")
        previous = deepcopy(data["offers"].get(row["key"], {}))
        entry = deepcopy(previous)
        if not matches(entry, row):
            entry.pop("reference", None)
            entry.update(
                price_key=row["price_key"], source_hash=row["content_hash"], manual={}, ai={}, revision=""
            )
        initial = deepcopy(entry)
        yield row, entry
        if entry == initial:
            return
        data["offers"][row["key"]] = entry
        if len(json.dumps(data, ensure_ascii=False).encode()) > MAX_BYTES:
            raise ValueError("Product correction storage is full.")
        atomic_json(file, data)


def effective(entry: dict, row: dict, field: str):
    for method in ("manual", "ai"):
        if field in entry.get(method, {}):
            return entry[method][field]
    return row.get("calc_basis" if field == "quantity" else field)


def history_value(value):
    if isinstance(value, dict):
        text = value["text"]
        return f"Per {text}" if value["mode"] == "rate" else text
    return value


def recorded_quantity(row: dict) -> dict | None:
    basis = row.get("calc_basis") or ""
    if basis == "priced each":
        return quantity("1 each", "rate")
    if basis == "dozen":
        return quantity("1 dozen", "package")
    matched = re.fullmatch(r"(?:package size|count) '([^']+)'|priced per (.+)", basis)
    if matched:
        try:
            return quantity(matched[1] or matched[2], "rate" if matched[2] else "package")
        except ValueError:
            pass
    return None


def changes_for(entry: dict, row: dict, fields: dict, actor: str, reasons=None) -> list[dict]:
    changes = []
    for field, value in fields.items():
        before = effective(entry, row, field)
        target = entry[actor]
        was_manual = actor == "manual" and field in target
        if value is None:
            target.pop(field, None)
        else:
            target[field] = value
        after = effective(entry, row, field)
        if before != after:
            changes.append(
                {
                    "field": field,
                    "before": history_value(before),
                    "after": history_value(after),
                    **({"reason": reasons[field]} if reasons and field in reasons else {}),
                }
            )
        elif actor == "manual" and was_manual != (field in target):
            automatic = "AI analysis" if field in entry["ai"] else "Original flyer"
            changes.append(
                {
                    "field": f"{field}_source",
                    "before": "Manual override" if was_manual else automatic,
                    "after": "Manual override" if field in target else automatic,
                }
            )
    return changes


def add_history(entry, actor, changes, *, analysis_at=None):
    if not changes:
        return None
    event = {
        "id": uuid4().hex,
        "at": now(),
        "actor": actor,
        "changes": changes,
        **({"analysis_at": analysis_at} if analysis_at else {}),
    }
    entry.setdefault("history", []).append(event)
    return event


def edit(config: Config, request: dict) -> dict:
    if not isinstance(request, dict):
        raise ValueError("Invalid product action.")
    item_id, action = request.get("id"), request.get("action")
    if type(item_id) is not int or item_id < 1:
        raise ValueError("Invalid offer.")
    keys = {"id", "action", "key", "price_key", "source_hash"}
    if action == "edit":
        keys |= {"revision", "fields"}
    elif action == "delete":
        keys.add("event_id")
    elif action == "clear":
        keys.add("through")
    else:
        raise ValueError("Invalid product action.")
    if set(request) != keys:
        raise ValueError("Invalid product action.")
    with edit_storage(config, item_id) as (row, entry):
        initial = deepcopy(entry)
        if any(
            request[key] != row[source]
            for key, source in (("key", "key"), ("price_key", "price_key"), ("source_hash", "content_hash"))
        ):
            raise CategoryConflict("The source offer changed. Reload before editing.")
        if action == "edit":
            fields = request["fields"]
            if (
                not isinstance(fields, dict)
                or not fields
                or not fields.keys() <= TEXT_LIMITS.keys() | {"quantity"}
            ):
                raise ValueError("Choose supported product fields to edit.")
            normalized = {}
            for field, value in fields.items():
                if value is None:
                    normalized[field] = None
                elif field == "quantity":
                    if not isinstance(value, dict) or set(value) != {"text", "mode"}:
                        raise ValueError("Enter a supported quantity and pricing basis.")
                    normalized[field] = quantity(value["text"], value["mode"])
                elif (
                    isinstance(value, str)
                    and len(value) <= TEXT_LIMITS[field]
                    and (field != "name" or value.strip())
                ):
                    normalized[field] = value.strip()
                else:
                    raise ValueError("A product text field is blank or too long.")
            manual = deepcopy(entry["manual"])
            changes = changes_for(entry, row, normalized, "manual")
            if manual != entry["manual"]:
                if request["revision"] != entry["revision"]:
                    raise CategoryConflict("Someone else edited this offer. Reload before saving.")
                entry["revision"] = uuid4().hex
                add_history(entry, "manual", changes)
        elif action == "delete":
            identifier = request["event_id"]
            if not isinstance(identifier, str) or not EVENT_ID.fullmatch(identifier):
                raise ValueError("Invalid history entry.")
            if "-" in identifier:
                hidden = entry.setdefault("hidden", [])
                if identifier not in hidden:
                    hidden.append(identifier)
            elif any(event["id"] == identifier for event in entry.get("history", [])):
                entry["history"] = [event for event in entry["history"] if event["id"] != identifier]
        else:
            through = request["through"]
            if not isinstance(through, str) or not TIMESTAMP.fullmatch(through):
                raise ValueError("Invalid history date.")
            cutoff = datetime.fromisoformat(through.replace("Z", "+00:00"))
            old = entry.get("clear_through")
            if not old or datetime.fromisoformat(old.replace("Z", "+00:00")) < cutoff:
                entry["clear_through"] = through
            entry["history"] = [
                event for event in entry.get("history", []) if datetime.fromisoformat(event["at"]) > cutoff
            ]
        return {"saved": True, "changed": entry != initial}


def comparison_row(row: dict, fields: dict) -> dict:
    result = {**row, **fields}
    size = result.get("quantity")
    if size and result.get("price"):
        result.update(
            calc_unit=size["unit"],
            calc_unit_price=result["price"] / size["divisor"],
            calc_basis=f"priced per {size['text']}"
            if size["mode"] == "rate"
            else f"package size '{size['text']}'",
        )
    return result


def apply_analysis(
    config: Config,
    item: dict,
    result: dict,
    candidates: dict,
    reasons: dict,
    resolve_reference=None,
    replacement=None,
) -> dict:
    """Publish corroborated fields and the compatible automatic reference together."""
    if not candidates and resolve_reference is None:
        return {"changes": [], "review": [], "confirmed": []}
    price_file, category_file = correction_seed("price"), correction_seed("category")
    with (
        lock(price_file.with_suffix(price_file.suffix + ".lock")),
        lock(category_file.with_suffix(category_file.suffix + ".lock")),
        edit_storage(config, item["item_id"]) as (row, entry),
    ):
        from grocery_pipeline.enrichment.history import identity

        if (
            row["key"] != identity(item)
            or row["content_hash"] != item["content_hash"]
            or row["price"] != item["price"]
        ):
            raise CategoryConflict("The source offer changed during analysis. Analyze the refreshed offer.")
        application_key = result.get("application_key")
        receipt = entry.get("analysis_receipts", {}).get(application_key) if application_key else None
        if receipt:
            if receipt["revision"] == entry["revision"]:
                return receipt["result"]
            return {
                "changes": [],
                "confirmed": [],
                "review": ["The listing was edited after this result was saved. Saved edits were kept."],
            }
        initial = deepcopy(entry)
        manual_seeds = {
            "price": seed_entry("price", row["price_key"]),
            "category": seed_entry("category", row["key"]),
        }
        if replacement is not None and (
            replacement["revision"] != entry["revision"]
            or any(replacement[field] != manual_seeds[field] for field in manual_seeds)
        ):
            return {
                "changes": [],
                "confirmed": [],
                "review": ["The listing was edited after analysis started. Saved edits were kept."],
            }

        def active_seed(field):
            seed = manual_seeds[field]
            return seed if seed and entry.get("replaced", {}).get(field) != seed else None

        manual_price = (active_seed("price") or {}).get("price")
        review = []
        confirmed = []
        allowed = {}
        before_values = {}
        price_changed = candidates.get("price", row["price"]) != row["price"]
        stored_size = recorded_quantity(row)
        for field, value in candidates.items():
            seed = active_seed(field) if field in manual_seeds else None
            clarified = field in result.get("clarified_updates", {}) and field in {
                "name",
                "quantity",
                "price",
            }
            saved_manual = result.get("clarification", {}).get("manual", {})
            current_manual = seed[field] if seed else entry["manual"].get(field)
            if clarified and current_manual != saved_manual.get(field):
                if effective(entry, row, field) == value or seed and seed[field] == value:
                    confirmed.append(field)
                else:
                    review.append(
                        f"Kept your newer manual {field} correction. Save the clarification again to replace it."
                    )
                continue
            if replacement is None and not clarified and (field in entry["manual"] or seed):
                review.append(f"Kept your manual {field} correction.")
                continue
            before_values[field] = seed[field] if seed else effective(entry, row, field)
            if replacement is not None or clarified:
                entry["manual"].pop(field, None)
                if seed:
                    entry.setdefault("replaced", {})[field] = seed
            if effective(entry, row, field) == value:
                confirmed.append(field)
                continue
            if field == "quantity" and "quantity" not in entry["ai"] and row["calc_unit_price"] is not None:
                if (
                    stored_size
                    and row["price"]
                    and row["calc_unit"] == value["unit"]
                    and stored_size["mode"] == value["mode"]
                    and stored_size["divisor"] == value["divisor"]
                    and abs(row["calc_unit_price"] - row["price"] / value["divisor"]) <= 0.0001
                    and not price_changed
                ):
                    confirmed.append(field)
                    continue
            allowed[field] = value
        changes_for(entry, row, allowed, "ai", reasons)
        changes = [
            {
                "field": field,
                "before": history_value(before),
                "after": history_value(effective(entry, row, field)),
                "reason": reasons[field],
            }
            for field, before in before_values.items()
            if before != effective(entry, row, field)
        ]
        if initial != entry:
            entry["revision"] = uuid4().hex
        if (
            "name" not in candidates
            and "name" not in entry["manual"]
            and effective(entry, row, "name") == result.get("fields", {}).get("product")
        ):
            confirmed.append("name")

        reference_state = None
        from grocery_pipeline.matcher.score import NON_FOOD

        if (
            candidates.get("category") in NON_FOOD
            and effective(entry, row, "category") == candidates["category"]
        ):
            previous_reference = entry.pop("reference", None)
            if previous_reference:
                changes.append({"field": "reference", "before": previous_reference["series"], "after": None})
            reference_state = "excluded"
        if resolve_reference is not None and not entry["manual"].keys() & {"name", "brand", "description"}:
            effective_row = {**row, **entry["ai"], **entry["manual"]}
            if manual_price is not None:
                if active_seed("price"):
                    effective_row["price"] = manual_price
            if active_seed("category"):
                effective_row["category"] = active_seed("category")["category"]
            effective_row = comparison_row(effective_row, {})
            selection, original = resolve_reference(effective_row, row)
            if selection:
                before = entry.get("reference") or original or {}
                if before.get("product_id") != selection["product_id"]:
                    changes.append(
                        {"field": "reference", "before": before.get("series"), "after": selection["series"]}
                    )
                    reference_state = "updated"
                else:
                    reference_state = "confirmed"
                entry["reference"] = {**selection, "offer_revision": entry["revision"]}
            else:
                reference_state = "review"
        if changes:
            add_history(entry, "ai", changes, analysis_at=result["extracted_at"])
        applied = {
            "changes": changes,
            "review": review,
            "confirmed": confirmed,
            "reference_status": reference_state,
        }
        if application_key:
            receipts = entry.setdefault("analysis_receipts", {})
            receipts[application_key] = {"revision": entry["revision"], "result": applied}
            entry["analysis_receipts"] = dict(list(receipts.items())[-32:])
        return applied


def main() -> int:
    try:
        raw = sys.stdin.read(65537)
        if len(raw) > 65536:
            raise ValueError("Product action is too large.")
        result = edit(Config.env(), json.loads(raw))
    except CategoryConflict as error:
        result = {"status": 409, "error": str(error)}
    except (ValueError, TypeError) as error:
        result = {"status": 400, "error": str(error)}
    except Exception:
        result = {"status": 503, "error": "Could not save the product action. Previous data is retained."}
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
