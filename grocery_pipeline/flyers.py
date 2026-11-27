"""Run the existing flyer CLI and forward its opt-in, bounded progress events."""

from __future__ import annotations

import json
import os
import selectors
import subprocess
import sys
import time
from typing import Callable

from grocery_pipeline.common.config import Config

INGEST_TIMEOUT = 1800
COUNTERS = ("flyers_fetched", "items_written", "items_removed", "errors")
STAGES = {"listing", "fetching", "saved", "fetch_error", "complete"}


def public_progress(value: object) -> dict | None:
    if not isinstance(value, dict) or not isinstance(value.get("stage"), str) or value["stage"] not in STAGES:
        return None
    if not isinstance(value.get("message"), str):
        return None
    if any(type(value.get(key)) is not int or not 0 <= value[key] <= 10**12 for key in COUNTERS):
        return None
    store = value.get("current_store")
    return {
        "stage": value["stage"],
        "message": value["message"][:240],
        "current_store": store[:100] if isinstance(store, str) else None,
        **{key: value[key] for key in COUNTERS},
    }


def ingest(
    config: Config, report: Callable[[dict], None] = lambda _: None, flyer_ids: list[str] | None = None
) -> int:
    # Keep the original CLI, writer lock, network retries, transactions and classification.
    # Matching is owned by the parent job so it runs once and has visible progress.
    args = [sys.executable, "-u", "flyer_ingest.py", "--db", str(config.flyer), "--progress-json"]
    if flyer_ids is not None:
        from grocery_pipeline.flyer_catalog import validate_flyer_ids

        for identifier in validate_flyer_ids(flyer_ids):
            args.extend(["--flyer-id", identifier])
    config.flyer.parent.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen(
        args,
        stdout=subprocess.PIPE,
        stderr=None,
        env={**os.environ, "BENCHMARK_AFTER_INGEST": "0"},
    ) as child:
        deadline = time.monotonic() + INGEST_TIMEOUT
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(child.stdout, selectors.EVENT_READ)
                pending = b""
                while selector.get_map():
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise subprocess.TimeoutExpired("flyer_ingest", INGEST_TIMEOUT)
                    for key, _ in selector.select(min(1, remaining)):
                        chunk = os.read(key.fd, 65536)
                        if not chunk:
                            selector.unregister(key.fileobj)
                            break
                        pending += chunk
                        if len(pending) > 65536:
                            raise ValueError("Flyer ingest returned oversized progress output.")
                        while b"\n" in pending:
                            line, pending = pending.split(b"\n", 1)
                            try:
                                event = json.loads(line)
                            except (ValueError, UnicodeDecodeError):
                                continue
                            if isinstance(event, dict) and event.get("event") == "flyer_progress":
                                safe = public_progress(event)
                                if safe is not None:
                                    report(safe)
            return child.wait(timeout=max(0.01, deadline - time.monotonic()))
        except subprocess.TimeoutExpired as error:
            raise TimeoutError(
                "Flyer ingestion timed out; some offers may have updated. Retry the refresh."
            ) from error
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
