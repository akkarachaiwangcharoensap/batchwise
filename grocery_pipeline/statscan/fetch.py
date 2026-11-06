"""Conditional full-table downloads; incomplete archives never enter raw storage."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import tempfile
from urllib.parse import urlparse
import zipfile
from grocery_pipeline.common.config import Config, number
from grocery_pipeline.common.db import atomic_json, now, read_json
from grocery_pipeline.common.http import session


def validate_archive(path: Path) -> None:
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        if sorted(names) != ["18100245.csv", "18100245_MetaData.csv"]:
            raise ValueError("Expected the StatCan data and metadata CSV members only")
        if sum(x.file_size for x in archive.infolist()) > number("STATSCAN_MAX_CSV_BYTES", 100_000_000, 1):
            raise ValueError("Archive exceeds uncompressed size limit")
        if archive.testzip() is not None:
            raise ValueError("Corrupt ZIP checksum")


def fetch(config: Config, force: bool = False, replay: Path | None = None) -> dict:
    config.raw.mkdir(parents=True, exist_ok=True)
    manifest = read_json(config.state / "statscan-check.json", {})
    headers = {}
    if not force and manifest.get("source") == config.source and config.statscan.exists() and not replay:
        if manifest.get("etag"):
            headers["If-None-Match"] = manifest["etag"]
        elif manifest.get("last_modified"):
            headers["If-Modified-Since"] = manifest["last_modified"]
    fd, name = tempfile.mkstemp(dir=config.raw, suffix=".download")
    temp = Path(name)
    os.close(fd)
    try:
        response_headers = {}
        if replay:
            if replay.stat().st_size > number("STATSCAN_MAX_ARCHIVE_BYTES", 20_000_000, 1):
                raise ValueError("Archive exceeds download size limit")
            temp.write_bytes(replay.read_bytes())
        else:
            if urlparse(config.source).scheme != "https":
                raise ValueError("STATSCAN_SOURCE_URL must use HTTPS")
            with (
                session() as client,
                client.get(config.source, headers=headers, timeout=(10, 60), stream=True) as response,
            ):
                if response.status_code == 304:
                    return {**manifest, "unchanged": True, "checked_at": now()}
                response.raise_for_status()
                response_headers = dict(response.headers)
                length = 0
                with temp.open("wb") as output:
                    for chunk in response.iter_content(65536):
                        length += len(chunk)
                        if length > number("STATSCAN_MAX_ARCHIVE_BYTES", 20_000_000, 1):
                            raise ValueError("Archive exceeds download size limit")
                        output.write(chunk)
                expected = response.headers.get("Content-Length")
                if expected and not response.headers.get("Content-Encoding") and length != int(expected):
                    raise ValueError("Incomplete download")
        validate_archive(temp)
        checksum = hashlib.sha256(temp.read_bytes()).hexdigest()
        destination = config.raw / f"{checksum}.zip"
        os.replace(temp, destination)
        return {
            "source": config.source,
            "path": str(destination),
            "sha256": checksum,
            "etag": response_headers.get("ETag"),
            "last_modified": response_headers.get("Last-Modified"),
            "checked_at": now(),
            "unchanged": manifest.get("sha256") == checksum and config.statscan.exists(),
        }
    finally:
        temp.unlink(missing_ok=True)


def save_check(config: Config, result: dict) -> None:
    atomic_json(config.state / "statscan-check.json", result)
