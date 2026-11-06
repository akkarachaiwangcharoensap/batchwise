"""Release regression and numeric validation before live data is touched."""

from __future__ import annotations

from datetime import datetime
import math
from grocery_pipeline.common.config import Config

MISSING = {"", "..", "...", "x", "F"}
ALLOWED_FLAGS = {"", "A", "B", "C", "D", "E", "p", "r"}


def numeric(row: dict) -> float | None:
    if row["VALUE"] in MISSING:
        return None
    value = float(row["VALUE"])
    if not math.isfinite(value) or value <= 0:
        raise ValueError("Nonpositive or nonfinite price")
    return value


def validate(rows: list[dict], config: Config, previous: dict | None) -> tuple[str, int]:
    if not rows:
        raise ValueError("Empty StatCan release")
    malformed = 0
    seen = {}
    for row in rows:
        datetime.strptime(row["REF_DATE"], "%Y-%m")
        coordinate = row["COORDINATE"].split(".")
        if len(coordinate) != 2 or not all(part.isdigit() for part in coordinate):
            raise ValueError("Unexpected StatCan dimension coordinate")
        key = (row["COORDINATE"], row["REF_DATE"])
        if key in seen and seen[key] != row:
            raise ValueError("Conflicting duplicate observation")
        seen[key] = row
        try:
            numeric(row)
        except ValueError:
            malformed += 1
        if row["UOM"] != "Dollars" or row["SCALAR_ID"] != "0":
            raise ValueError("Unsupported currency or scalar factor")
    latest = max(row["REF_DATE"] for row in rows)
    if malformed / len(rows) > config.malformed:
        raise ValueError(f"Malformed values exceed threshold: {malformed}/{len(rows)}")
    if previous:
        if len(rows) < previous["rows_read"] * (1 - config.max_drop):
            raise ValueError("Row count dropped more than configured threshold")
        if latest < previous["latest_month"]:
            raise ValueError("Latest reference month regressed")
    return latest, malformed
