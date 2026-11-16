"""Retry committed flyer storage cleanup automatically while readers hold a WAL."""

from __future__ import annotations

import os
import subprocess
import sys
import time

from flyer_ingest import compact_flyer_storage
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, read_json


def schedule(config: Config) -> None:
    path = config.state / "storage-cleanup.json"
    with lock(config.state / "storage-cleanup.schedule.lock"):
        atomic_json(path, {"pending": True, "requested_at": now()})
        subprocess.Popen(
            [sys.executable, "-m", "grocery_pipeline.storage_cleanup"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            env={
                **os.environ,
                "FLYER_DB": str(config.flyer),
                "PIPELINE_STATE_DIR": str(config.state),
            },
        )


def run(config: Config) -> None:
    path = config.state / "storage-cleanup.json"
    try:
        with lock(config.state / "storage-cleanup.worker.lock"):
            attempts = 0
            while read_json(path, {}).get("pending"):
                requested = read_json(path, {}).get("requested_at")
                attempts += 1
                try:
                    result = compact_flyer_storage(str(config.flyer))
                except Exception:
                    result = {"compacted": False}
                # Do not overwrite a request queued during the last attempt.
                with lock(config.state / "storage-cleanup.schedule.lock"):
                    if result["compacted"] and read_json(path, {}).get("requested_at") == requested:
                        atomic_json(path, {"pending": False, "finished_at": now(), "attempts": attempts})
                        return
                    atomic_json(path, {**read_json(path, {}), "attempts": attempts, "last_attempt_at": now()})
                if not result["compacted"]:
                    time.sleep(min(30, attempts * 2))
    except FileNotFoundError:
        return


if __name__ == "__main__":
    run(Config.env())
