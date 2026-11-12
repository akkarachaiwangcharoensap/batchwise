"""Inventory and explicit deletion of app-owned backup/download files."""

from __future__ import annotations

from contextlib import ExitStack
from pathlib import Path
import re

from flyer_ingest import single_instance
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import digest, lock

BACKUP = re.compile(r"^(?:(?:flyers|comparisons|monthly-averages)-)?[a-f0-9-]{36}\.db$")
DOWNLOAD = re.compile(r"^(?:[a-f0-9]{64}\.zip|[A-Za-z0-9_.-]+\.download)$")


def inventory(config: Config, kind: str) -> dict:
    candidates = []
    directory = config.state / "cleanup-backups" if kind == "backups" else config.raw
    if directory.exists():
        pattern = BACKUP if kind == "backups" else DOWNLOAD
        candidates.extend(
            (f"file:{path.name}", path) for path in directory.iterdir() if pattern.fullmatch(path.name)
        )
    if kind == "backups":
        candidates.extend(
            (f"previous:{name}", Path(str(path) + ".previous"))
            for name, path in [
                ("flyers", config.flyer),
                ("statscan", config.statscan),
                ("matcher", config.benchmark),
            ]
        )
    result = {}
    for identifier, path in candidates:
        try:
            stat = path.lstat()
            if path.is_symlink() or not path.is_file():
                continue
        except FileNotFoundError:
            continue
        result[identifier] = {
            "path": path,
            "bytes": stat.st_size,
            "mtime": stat.st_mtime_ns,
            "inode": stat.st_ino,
            "device": stat.st_dev,
        }
    return result


def remove_files(config: Config, kind: str, ids: list[str] | None, expected: str | None = None) -> dict:
    if (
        kind not in ("backups", "downloads")
        or ids is not None
        and (
            not ids
            or len(ids) > 100
            or any(not isinstance(value, str) for value in ids)
            or len(set(ids)) != len(ids)
        )
    ):
        raise ValueError("Select valid backup or download files.")
    with ExitStack() as stack:
        stack.enter_context(single_instance(str(config.flyer)))
        for path in (config.statscan, config.benchmark):
            stack.enter_context(lock(Path(str(path) + ".lock"), blocking=False))
        files = inventory(config, kind)
        selected = sorted(files if ids is None else ids)
        if any(identifier not in files for identifier in selected):
            raise ValueError("A selected file changed or was removed. Refresh the file list.")
        evidence = [
            {"id": identifier, **{key: value for key, value in files[identifier].items() if key != "path"}}
            for identifier in selected
        ]
        result = {
            "fingerprint": digest([kind, evidence]),
            "files": len(selected),
            "bytes": sum(files[identifier]["bytes"] for identifier in selected),
        }
        if expected is None:
            return result
        if expected != result["fingerprint"]:
            raise ValueError("Files changed since the preview. Review again.")
        removed = freed = 0
        for identifier in selected:
            try:
                files[identifier]["path"].unlink()
                removed += 1
                freed += files[identifier]["bytes"]
            except OSError:
                return {
                    **result,
                    "removed": True,
                    "removedFiles": removed,
                    "reclaimedBytes": freed,
                    "fileWarning": "Some files could not be removed. Refresh the list and retry the remaining files.",
                }
        return {**result, "removed": True, "removedFiles": removed, "reclaimedBytes": freed}
