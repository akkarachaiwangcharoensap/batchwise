"""Protected web callers delegate shared category seed writes to this worker."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys

from flyer_ingest import CATEGORY_RULES
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, readonly

CATEGORIES = {name for name, _ in CATEGORY_RULES} | {"uncategorized"}
KEY_SQL = "json_array(f.source_flyer_id,i.source_item_id,m.name,i.name,i.brand,COALESCE(i.valid_from,f.valid_from),COALESCE(i.valid_to,f.valid_to))"


class CategoryConflict(ValueError):
    pass


def update_category(flyer: Path, destination: Path, request: dict) -> dict:
    if (
        type(request.get("id")) is not int
        or request["id"] < 1
        or not isinstance(request.get("key"), str)
        or len(request["key"]) > 4096
        or request.get("category") not in CATEGORIES | {None}
        or request.get("expected") not in CATEGORIES | {None}
    ):
        raise ValueError("Invalid category correction.")
    with lock(destination.with_suffix(destination.suffix + ".lock")):
        with lock(Path(str(flyer) + ".lock")):
            with readonly(flyer) as conn:
                row = conn.execute(
                    f"SELECT {KEY_SQL} AS key, i.category AS source_category, i.content_hash FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=?",
                    (request["id"],),
                ).fetchone()
            if not row or row["key"] != request["key"]:
                raise CategoryConflict("This item changed or was removed. Reload it before editing.")
            if destination.exists():
                if destination.stat().st_size > 10_000_000:
                    raise ValueError("Category correction storage is too large.")
                data = json.loads(destination.read_text())
            else:
                data = {"version": 1, "entries": []}
            if data.get("version") != 1 or not isinstance(data.get("entries"), list):
                raise ValueError("Category correction storage is invalid; no changes were saved.")
            entries = {}
            for entry in data["entries"]:
                if (
                    not isinstance(entry, dict)
                    or not isinstance(entry.get("key"), str)
                    or entry.get("category") not in CATEGORIES
                    or not isinstance(entry.get("updated_at"), str)
                    or len(entry["key"]) > 4096
                    or entry["key"] in entries
                ):
                    raise ValueError("Category correction storage is invalid; no changes were saved.")
                identity = json.loads(entry["key"])
                if (
                    not isinstance(identity, list)
                    or len(identity) != 7
                    or any(value is not None and not isinstance(value, str) for value in identity)
                ):
                    raise ValueError("Category correction identity is invalid.")
                entries[entry["key"]] = entry
            key, category = request["key"], request["category"]
            existing = entries.get(key, {}).get("category")
            from grocery_pipeline.product_details import seed_superseded, analysis_field

            superseded = seed_superseded(Config.env(), "category", entries.get(key), key, row["content_hash"])
            applied_category = analysis_field(Config.env(), "category", key, row["content_hash"])
            source_category = applied_category if applied_category is not None else row["source_category"]
            if existing == category and not superseded:
                return {"saved": True, "changed": False}
            if existing != request["expected"]:
                raise CategoryConflict("Another user changed this category. Reload before saving.")
            if category is None:
                entries.pop(key, None)
            else:
                entries[key] = {"key": key, "category": category, "updated_at": now()}
            if len(entries) > 10000:
                raise ValueError(
                    "Category correction limit reached. Ask the operator to review older corrections."
                )
            payload = {
                "version": 1,
                "entries": sorted(entries.values(), key=lambda e: e["key"]),
                "history": [
                    *data.get("history", []),
                    {
                        "key": key,
                        "at": now(),
                        "category": category,
                        "before": existing if existing is not None and not superseded else source_category,
                        "after": category if category is not None else source_category,
                    },
                ],
            }
            if (
                not isinstance(data.get("history", []), list)
                or len(json.dumps(payload, ensure_ascii=False).encode()) > 10_000_000
            ):
                raise ValueError("Correction history storage is invalid or full; no changes were saved.")
            atomic_json(destination, payload)
            return {"saved": True, "changed": True}


def main() -> int:
    try:
        raw = sys.stdin.read(8193)
        if len(raw) > 8192:
            raise ValueError("Category correction request is too large.")
        request = json.loads(raw)
        if not isinstance(request, dict):
            raise ValueError("Invalid category correction.")
        destination = Path(
            os.environ.get("FLYER_CATEGORY_OVERRIDES", "data/curated/item-categories.json")
        ).resolve()
        result = update_category(Config.env().flyer, destination, request)
    except CategoryConflict as error:
        result = {"status": 409, "error": str(error)}
    except (ValueError, TypeError):
        result = {"status": 400, "error": "Category correction could not be validated. Reload and try again."}
    except Exception:
        result = {
            "status": 503,
            "error": "Category correction could not be saved. Check the worker configuration and storage permissions.",
        }
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
