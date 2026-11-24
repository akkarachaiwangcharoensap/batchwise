"""Protected price corrections: worker-owned seeds, immutable source databases."""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import sys

from grocery_pipeline.categories import KEY_SQL as CATEGORY_KEY_SQL, CategoryConflict
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, readonly

KEY_SQL = f"json_array(''||{CATEGORY_KEY_SQL},i.price,i.calc_unit,i.calc_unit_price,i.calc_basis,i.pre_price_text,i.post_price_text,i.description,i.sale_story)"


def valid_price(value):
    return (
        type(value) in (int, float)
        and math.isfinite(value)
        and 0 < value <= 100000
        and abs(value * 100 - round(value * 100)) < 1e-7
    )


def update_price(flyer: Path, destination: Path, request: dict) -> dict:
    if (
        set(request) != {"id", "key", "price", "expected"}
        or type(request.get("id")) is not int
        or request["id"] < 1
        or not isinstance(request.get("key"), str)
        or len(request["key"]) > 4096
        or any(
            value is not None and not valid_price(value)
            for value in (request.get("price"), request.get("expected"))
        )
    ):
        raise ValueError("Invalid price correction.")
    with lock(destination.with_suffix(destination.suffix + ".lock")):
        with lock(Path(str(flyer) + ".lock")):
            with readonly(flyer) as conn:
                row = conn.execute(
                    f"SELECT {KEY_SQL} AS key, i.price AS source_price, i.content_hash, {CATEGORY_KEY_SQL} AS category_key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=?",
                    (request["id"],),
                ).fetchone()
            if not row or row["key"] != request["key"]:
                raise CategoryConflict("This item or its source price changed. Reload before editing.")
            if destination.exists():
                if destination.stat().st_size > 10000000:
                    raise ValueError("Price correction storage is too large.")
                data = json.loads(destination.read_text())
            else:
                data = {"version": 1, "entries": []}
            if (
                data.get("version") != 1
                or not isinstance(data.get("entries"), list)
                or len(data["entries"]) > 10000
            ):
                raise ValueError("Invalid price correction storage.")
            entries = {}
            for entry in data["entries"]:
                if (
                    not isinstance(entry, dict)
                    or not isinstance(entry.get("key"), str)
                    or len(entry["key"]) > 4096
                    or not valid_price(entry.get("price"))
                    or not isinstance(entry.get("updated_at"), str)
                    or entry["key"] in entries
                ):
                    raise ValueError("Invalid price correction storage.")
                identity = json.loads(entry["key"])
                if (
                    not isinstance(identity, list)
                    or len(identity) != 9
                    or not isinstance(identity[0], str)
                    or any(v is not None and type(v) not in (str, int, float) for v in identity)
                ):
                    raise ValueError("Invalid price correction identity.")
                entries[entry["key"]] = entry
            key, price = request["key"], request["price"]
            existing = entries.get(key, {}).get("price")
            from grocery_pipeline.product_details import seed_superseded

            superseded = seed_superseded(
                Config.env(), "price", entries.get(key), row["category_key"], row["content_hash"]
            )
            if existing == price and not superseded:
                return {"saved": True, "changed": False}
            if existing != request["expected"]:
                raise CategoryConflict("Another user changed this price. Reload before saving.")
            if price is None:
                entries.pop(key, None)
            else:
                entries[key] = {"key": key, "price": price, "updated_at": now()}
            if len(entries) > 10000:
                raise ValueError("Price correction limit reached.")
            from grocery_pipeline.product_details import analysis_price

            applied_price = analysis_price(Config.env(), row)
            source_price = applied_price if applied_price is not None else row["source_price"]
            payload = {
                "version": 1,
                "entries": sorted(entries.values(), key=lambda e: e["key"]),
                "history": [
                    *data.get("history", []),
                    {
                        "key": key,
                        "at": now(),
                        "price": price,
                        "before": existing if existing is not None and not superseded else source_price,
                        "after": price if price is not None else source_price,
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
            raise ValueError("Request too large.")
        request = json.loads(raw)
        if not isinstance(request, dict):
            raise ValueError("Invalid request.")
        destination = Path(os.environ.get("FLYER_PRICE_OVERRIDES", "data/curated/item-prices.json")).resolve()
        result = update_price(Config.env().flyer, destination, request)
    except CategoryConflict as error:
        result = {"status": 409, "error": str(error)}
    except (ValueError, TypeError):
        result = {"status": 400, "error": "Price correction could not be validated. Reload and try again."}
    except Exception:
        result = {"status": 503, "error": "Price correction could not be saved. Previous data is retained."}
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
