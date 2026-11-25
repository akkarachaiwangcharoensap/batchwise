"""Discover current grocery flyers without fetching items or opening databases."""

from __future__ import annotations

import json
import os
import sys

from flyer_ingest import (
    fetch_flyers,
    flyer_categories,
    now_str,
    make_session,
    parse_flyer,
    parse_locations,
)


def validate_flyer_ids(value: object) -> list[str]:
    if (
        not isinstance(value, list)
        or not 1 <= len(value) <= 2000
        or any(
            not isinstance(item, str)
            or not 1 <= len(item) <= 128
            or not item.isascii()
            or not all(c.isalnum() or c in "_-" for c in item)
            for item in value
        )
    ):
        raise ValueError("Select at least one flyer (maximum 2000 valid flyer IDs).")
    return sorted(set(value))


def discover(locations: list[str], session=None) -> dict:
    parsed = parse_locations(locations)
    if not parsed:
        raise ValueError("Choose a flyer location.")
    flyers = {}
    with session or make_session() as client:
        for postal, region in parsed:
            data = fetch_flyers(client, postal)
            for raw in data["flyers"]:
                if not isinstance(raw, dict) or "groceries" not in {c.lower() for c in flyer_categories(raw)}:
                    continue
                flyer = parse_flyer(raw, region, postal)
                if flyer is None or (flyer["valid_to"] and flyer["valid_to"] < now_str()):
                    continue
                identifier = flyer["source_flyer_id"]
                validate_flyer_ids([identifier])
                flyers[identifier] = {
                    "id": identifier,
                    "store": flyer["merchant"].strip().lower(),
                    "merchant": flyer["merchant"],
                    "name": flyer["name"],
                    "logoUrl": flyer["logo_url"],
                    "validFrom": flyer["valid_from"],
                    "validTo": flyer["valid_to"],
                }
    if len(flyers) > 2000:
        raise ValueError("Too many available flyers; choose a single postal area.")
    return {
        "locations": sorted({postal for postal, _ in parsed}),
        "flyers": sorted(flyers.values(), key=lambda f: (f["store"], f["id"])),
    }


def main() -> int:
    try:
        if os.environ.get("FLYER_REFRESH_ENABLED") != "1":
            raise ValueError("Flyer downloads are disabled.")
        result = discover(
            [value for value in os.environ.get("FLYER_LOCATIONS", "").split(",") if value.strip()]
        )
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
