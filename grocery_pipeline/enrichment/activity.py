"""Clear the listed activity for one source identity without changing its values."""

from contextlib import ExitStack
import hashlib
import json
import os
from pathlib import Path
import sys

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, read_json, readonly
from grocery_pipeline.prices import KEY_SQL as PRICE_KEY_SQL
from grocery_pipeline.enrichment.capture import source_inventory
from grocery_pipeline.enrichment.history import identity


def clear_activity(config, item_id, expected):
    if type(item_id) is not int or item_id < 1 or not isinstance(expected, str) or len(expected) > 4096:
        raise ValueError("Invalid item identity.")
    seeds = {
        "category": Path(
            os.environ.get("FLYER_CATEGORY_OVERRIDES", "data/curated/item-categories.json")
        ).resolve(),
        "price": Path(os.environ.get("FLYER_PRICE_OVERRIDES", "data/curated/item-prices.json")).resolve(),
    }
    file = (
        config.state
        / "enrichment"
        / "item-history"
        / (hashlib.sha256(expected.encode()).hexdigest() + ".json")
    )
    locks = [p.with_suffix(p.suffix + ".lock") for p in seeds.values()] + [file.with_suffix(".lock")]
    with ExitStack() as stack:
        for path in dict.fromkeys(locks):
            stack.enter_context(lock(path, blocking=False))
        items = source_inventory(config.flyer, [item_id])
        if len(items) != 1 or identity(items[0]) != expected:
            return {"error": "This offer changed. Reload it before clearing activity.", "status": 409}
        with readonly(config.flyer) as source:
            price_key = source.execute(
                f"SELECT {PRICE_KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=?",
                (item_id,),
            ).fetchone()["key"]
        state = read_json(file, {})
        if state and state.get("identity") != expected:
            raise ValueError("Activity identity is invalid.")
        hidden = dict(state.get("hidden_manual_activity", {}))
        for field, path in seeds.items():
            if path.exists() and path.stat().st_size > 10_000_000:
                raise ValueError("Correction history is too large.")
            seed = read_json(path, {"version": 1, "entries": []})
            if (
                not isinstance(seed, dict)
                or seed.get("version") != 1
                or not isinstance(seed.get("entries"), list)
                or not isinstance(seed.get("history", []), list)
            ):
                raise ValueError("Correction history is invalid.")
            selector = price_key if field == "price" else expected
            hidden[field] = sorted(
                set(hidden.get(field, []))
                | {
                    hashlib.sha256(
                        json.dumps(
                            [selector, entry["at"] if "at" in entry else entry["updated_at"]],
                            ensure_ascii=False,
                            separators=(",", ":"),
                        ).encode()
                    ).hexdigest()
                    for entry in [*seed.get("history", []), *seed["entries"]]
                    if isinstance(entry, dict)
                    and entry.get("key") == selector
                    and isinstance(entry.get("at", entry.get("updated_at")), str)
                }
            )
        item = items[0]
        state.update(
            version=1, identity=expected, events=[], activity_cleared_at=now(), hidden_manual_activity=hidden
        )
        state.setdefault("source_hash", item["content_hash"])
        state.setdefault("source_price", item["price"])
        atomic_json(file, state)
        return {"cleared": True}


def main():
    try:
        raw = sys.stdin.read(8193)
        request = json.loads(raw) if len(raw) <= 8192 else None
        if not isinstance(request, dict) or set(request) != {"id", "key"}:
            raise ValueError("Invalid request.")
        result = clear_activity(Config.env(), request["id"], request["key"])
    except BlockingIOError:
        result = {"error": "Item activity is updating. Try again.", "status": 409}
    except Exception:
        result = {"error": "Activity could not be cleared. Reload and try again.", "status": 503}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
