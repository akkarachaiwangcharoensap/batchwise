"""Protected web cleanup adapter. The flyer ingest module owns source writes."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys

from flyer_ingest import AlreadyRunning, cleanup_data
from grocery_pipeline.common.config import Config


def corrected_ids() -> set[tuple[str, str]]:
    protected = set()
    for setting, default, nested in [
        ("FLYER_CATEGORY_OVERRIDES", "data/curated/item-categories.json", False),
        ("FLYER_PRICE_OVERRIDES", "data/curated/item-prices.json", True),
    ]:
        path = Path(os.environ.get(setting, default))
        if not path.exists():
            continue
        if path.stat().st_size > 10000000:
            raise ValueError("Correction storage is too large.")
        data = json.loads(path.read_text())
        if data.get("version") != 1 or not isinstance(data.get("entries"), list):
            raise ValueError("Invalid correction storage.")
        for entry in data["entries"]:
            key = json.loads(entry["key"])
            identity = json.loads(key[0]) if nested else key
            protected.add((identity[0], identity[1]))
    return protected


def main() -> int:
    try:
        raw = sys.stdin.read(2049)
        if len(raw) > 2048:
            raise ValueError("Request is too large.")
        request = json.loads(raw)
        if (
            not isinstance(request, dict)
            or set(request) != {"expiredDays", "fingerprint"}
            or request["expiredDays"] is not None
            and type(request["expiredDays"]) is not int
            or request["fingerprint"] is not None
            and (not isinstance(request["fingerprint"], str) or len(request["fingerprint"]) != 64)
        ):
            raise ValueError("Invalid cleanup request.")
        config = Config.env()
        result = cleanup_data(
            str(config.flyer),
            config.state / "cleanup-backups",
            expired_days=request["expiredDays"],
            expected=request["fingerprint"],
            protected=corrected_ids,
        )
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
    except AlreadyRunning:
        result = {
            "status": 409,
            "error": "Flyers are updating. Wait for the update to finish and preview again.",
        }
    except ValueError as error:
        result = {"status": 409, "error": str(error)}
    except Exception:
        result = {
            "status": 503,
            "error": "Cleanup could not finish. Preview again to check the current data.",
        }
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
