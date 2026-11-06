"""CSV and dimension metadata parsing, preserving source identities and flags."""

from __future__ import annotations

import csv
import io
import zipfile
from pathlib import Path

REQUIRED = {
    "REF_DATE",
    "GEO",
    "DGUID",
    "Products",
    "UOM",
    "UOM_ID",
    "SCALAR_FACTOR",
    "SCALAR_ID",
    "VECTOR",
    "COORDINATE",
    "VALUE",
    "STATUS",
    "SYMBOL",
    "TERMINATED",
    "DECIMALS",
}


def parse(path: Path) -> tuple[list[dict], dict[str, str]]:
    with zipfile.ZipFile(path) as archive:
        with io.TextIOWrapper(archive.open("18100245.csv"), encoding="utf-8-sig", newline="") as text:
            reader = csv.DictReader(text)
            if not REQUIRED.issubset(reader.fieldnames or []):
                raise ValueError(
                    f"Missing required StatCan columns: {sorted(REQUIRED - set(reader.fieldnames or []))}"
                )
            rows = list(reader)
        metadata = list(csv.reader(io.StringIO(archive.read("18100245_MetaData.csv").decode("utf-8-sig"))))
    notes = {}
    for row in metadata:
        if len(row) >= 7 and row[0] == "2" and row[3].isdigit():
            notes[row[3]] = row[6]
    if not rows or not notes:
        raise ValueError("Empty data or missing product dimension metadata")
    return rows, notes
