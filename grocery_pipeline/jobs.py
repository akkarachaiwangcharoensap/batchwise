"""Durable background jobs with process-held dataset locks and atomic status files."""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
import uuid
import sqlite3
from typing import Callable
from datetime import datetime, timedelta, timezone
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, lock, now, read_json
from grocery_pipeline.common.process import alive

DATASETS = {"statscan", "matcher", "flyers", "enrichment"}


def flyer_source_loaded(config: Config) -> bool:
    """Monthly data can load independently of absent or uninitialized flyers."""
    from grocery_pipeline.common.db import readonly

    if not config.flyer.exists():
        return False
    try:
        with readonly(config.flyer) as conn:
            return conn.execute("SELECT 1 FROM items LIMIT 1").fetchone() is not None
    except sqlite3.Error:
        return False


def enqueue(
    config: Config,
    dataset: str,
    force: bool = False,
    analysis_action: str = "auto",
    *,
    item_id=None,
    item_key=None,
    flyer_ids=None,
    analysis_selection=None,
    analysis_recovery=None,
) -> dict:
    if analysis_recovery is not None:
        from grocery_pipeline.enrichment.recovery import root_for, HASH

        fields = {"scope", "snapshot", "item_id", "revision"}
        if not isinstance(analysis_recovery, dict) or set(analysis_recovery) not in (
            fields,
            fields | {"fresh"},
        ):
            raise ValueError("Invalid recovery scope.")
        fresh = analysis_recovery.get("fresh") is True
        if (
            dataset != "enrichment"
            or analysis_selection is not None
            or analysis_action != ("restart" if fresh else "resume")
            or ("fresh" in analysis_recovery and not fresh)
            or (fresh and analysis_recovery["scope"] != "item")
        ):
            raise ValueError("Invalid recovery action.")
        root_for(config, analysis_recovery["scope"], analysis_recovery["item_id"])
        if not isinstance(analysis_recovery["snapshot"], str) or not HASH.fullmatch(
            analysis_recovery["snapshot"]
        ):
            raise ValueError("Invalid recovery snapshot.")
        if not isinstance(analysis_recovery["revision"], str) or (
            analysis_recovery["revision"] and not HASH.fullmatch(analysis_recovery["revision"])
        ):
            raise ValueError("Invalid clarification revision.")
        if (analysis_recovery["scope"] == "item" and item_id != analysis_recovery["item_id"]) or (
            analysis_recovery["scope"] == "weekly" and item_id is not None
        ):
            raise ValueError("Recovery scope differs from the selected item.")
    if analysis_selection is not None:
        from grocery_pipeline.enrichment.selection import validate_selection

        if dataset != "enrichment" or item_id is not None:
            raise ValueError("Selection applies only to weekly analysis.")
        analysis_selection = validate_selection(analysis_selection)
    if flyer_ids is not None:
        from grocery_pipeline.flyer_catalog import validate_flyer_ids

        if dataset != "flyers":
            raise ValueError("Flyer selection only applies to flyers.")
        flyer_ids = validate_flyer_ids(flyer_ids)
    if item_id is not None and (
        dataset != "enrichment"
        or type(item_id) is not int
        or item_id < 1
        or not isinstance(item_key, str)
        or len(item_key) > 4096
    ):
        raise ValueError("Invalid item analysis scope.")
    if (
        analysis_action not in {"auto", "start", "resume", "restart"}
        or dataset != "enrichment"
        and analysis_action != "auto"
    ):
        raise ValueError("Invalid analysis action.")
    if dataset not in DATASETS:
        raise ValueError("Unknown dataset")
    config.state.mkdir(parents=True, exist_ok=True)
    with lock(config.state / f"{dataset}.enqueue.lock"):
        active = read_json(config.state / f"{dataset}.active.json", {})
        if active:
            job = read_json(config.state / "jobs" / (active["id"] + ".json"), {})
            if job.get("status") in ["queued", "running"] and alive(job.get("pid")):
                if dataset == "enrichment" and (
                    analysis_recovery is not None or job.get("analysis_recovery") is not None
                ):
                    raise ValueError("Another analysis is running. Wait for it to finish or cancel it first.")
                if dataset == "enrichment" and job.get("analysis_item_id") != item_id:
                    raise ValueError("Another analysis is running. Wait for it to finish or cancel it first.")
                if (
                    dataset == "enrichment"
                    and analysis_selection is not None
                    and job.get("analysis_selection") != analysis_selection
                ):
                    raise ValueError(
                        "Another analysis selection is running. Wait for it to finish or cancel it first."
                    )
                if dataset == "flyers" and job.get(
                    "flyer_locations", os.environ.get("FLYER_LOCATIONS")
                ) != os.environ.get("FLYER_LOCATIONS"):
                    raise ValueError("Another location is refreshing. Wait for it to finish, then retry.")
                if dataset == "flyers" and job.get("flyer_ids") != flyer_ids:
                    raise ValueError(
                        "Another flyer selection is refreshing. Wait for it to finish, then retry."
                    )
                if dataset == "enrichment" and analysis_action in {"start", "restart"}:
                    raise ValueError(
                        "Cancel the active analysis and wait for it to stop before starting a fresh run."
                    )
                return job
            if job.get("status") in ["queued", "running"]:
                job.update(
                    status="failed",
                    stage="failed",
                    message="Worker stopped unexpectedly. Retry this dataset.",
                    finished_at=now(),
                )
                atomic_json(config.state / "jobs" / (job["id"] + ".json"), job)
        identifier = str(uuid.uuid4())
        job = {
            "id": identifier,
            "dataset": dataset,
            "force": force,
            "status": "queued",
            "stage": "queued",
            "started_at": now(),
            "message": "Queued",
        }
        if dataset == "enrichment":
            job["analysis_action"] = analysis_action
            if analysis_recovery is not None:
                job["analysis_recovery"] = analysis_recovery
            if analysis_selection is not None:
                job["analysis_selection"] = analysis_selection
            if item_id is not None:
                job.update(analysis_item_id=item_id, analysis_item_key=item_key)
        if dataset == "flyers":
            job["flyer_locations"] = os.environ.get("FLYER_LOCATIONS", "")
            if flyer_ids is not None:
                job["flyer_ids"] = flyer_ids
        path = config.state / "jobs" / (identifier + ".json")
        atomic_json(path, job)
        log_path = config.state / "jobs" / (identifier + ".log")
        with log_path.open("ab") as log:
            child = subprocess.Popen(
                [sys.executable, "-m", "grocery_pipeline", "worker", "--job-id", identifier],
                stdout=log,
                stderr=log,
                stdin=subprocess.DEVNULL,
                **(
                    {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
                    if os.name == "nt"
                    else {"start_new_session": True}
                ),
                env={
                    **os.environ,
                    "FLYER_DB": str(config.flyer),
                    "STATSCAN_DB": str(config.statscan),
                    "BENCHMARK_DB": str(config.benchmark),
                    "PIPELINE_STATE_DIR": str(config.state),
                    "PIPELINE_RAW_DIR": str(config.raw),
                    "BENCHMARK_SEEDS": str(config.seeds),
                    "STATSCAN_SOURCE_URL": config.source,
                    "NEAR_BENCHMARK_PCT": str(config.near),
                    "BENCHMARK_MAX_AGE_DAYS": str(config.max_age),
                    "BENCHMARK_RETENTION_DAYS": str(config.retention),
                    "STATSCAN_MAX_ROW_DROP": str(config.max_drop),
                    "STATSCAN_MAX_MALFORMED": str(config.malformed),
                },
            )
        job["pid"] = child.pid
        atomic_json(path, job)
        atomic_json(config.state / f"{dataset}.active.json", {"id": identifier})
        return job


def execute(
    config: Config,
    dataset: str,
    force: bool = False,
    replay: Path | None = None,
    progress: Callable[[str], None] = lambda _: None,
    flyer_progress: Callable[[dict], None] = lambda _: None,
    cancelled: Callable[[], bool] = lambda: False,
    analysis_action: str = "auto",
    item_id=None,
    item_key=None,
    flyer_ids=None,
    analysis_selection=None,
    analysis_recovery=None,
) -> dict:
    from grocery_pipeline.statscan.load import refresh, source_loaded
    from grocery_pipeline.matcher.persist import rebuild

    if dataset == "enrichment":
        from grocery_pipeline.enrichment.weekly import run_weekly

        return run_weekly(
            config,
            flyer_progress,
            cancelled=cancelled,
            action=analysis_action,
            **({"item_id": item_id, "item_key": item_key} if item_id is not None else {}),
            **({"selection": analysis_selection} if analysis_selection is not None else {}),
            **({"recovery": analysis_recovery} if analysis_recovery is not None else {}),
        )
    if dataset == "matcher":
        with lock(Path(str(config.benchmark) + ".lock")):
            return rebuild(config, progress)
    if dataset == "statscan":
        with lock(Path(str(config.statscan) + ".lock")):
            result = refresh(config, force, replay, progress)
            if flyer_source_loaded(config):
                try:
                    matching = execute(config, "matcher", progress=progress)
                    result["matching"] = matching
                except Exception as error:
                    result["matching_error"] = str(error)
                    result["message"] += "; source is live but matching failed: " + str(error)
            return result
    if dataset == "flyers":
        if os.environ.get("FLYER_REFRESH_ENABLED") != "1" or not os.environ.get("FLYER_LOCATIONS"):
            raise ValueError(
                "Flyer refresh requires FLYER_REFRESH_ENABLED=1 and server-owned FLYER_LOCATIONS"
            )
        from grocery_pipeline.flyers import ingest

        progress("downloading")
        code = ingest(config, flyer_progress, flyer_ids=flyer_ids)
        if code not in [0, 1]:
            raise ValueError(f"Flyer ingest exited {code}; check worker log")
        result = {
            "message": "Flyers refreshed"
            if code == 0
            else "Flyers refreshed with some fetch errors; review the activity and retry.",
            "flyer_status": "ok" if code == 0 else "partial",
        }
        # Source downloads have already committed. Reference availability must
        # never determine whether a successful flyer fetch is retained.
        try:
            with lock(Path(str(config.statscan) + ".lock")):
                if source_loaded(config):
                    result["statscan_status"] = "available"
                else:
                    refresh(config, progress=lambda stage: progress(f"statscan_{stage}"))
                    if not source_loaded(config):
                        raise ValueError("The monthly source has no published observations.")
                    result["statscan_status"] = "loaded"
                progress("matching")
                try:
                    result["matching"] = execute(config, "matcher", progress=progress)
                except Exception as error:
                    result["matching_error"] = str(error)
                    result["message"] += "; flyer data is saved but price matching failed."
        except Exception as error:
            result["statscan_status"] = "failed"
            result["statscan_error"] = str(error)
            result["message"] += (
                " Flyer offers are saved, but Statistics Canada data could not be loaded."
                " Use Load Statistics Canada data to retry."
            )
        return result
    raise ValueError("Unknown dataset")


def worker(config: Config, identifier: str) -> dict:
    uuid.UUID(identifier)
    path = config.state / "jobs" / (identifier + ".json")
    # Enqueue holds this lock until it has persisted the child's PID.
    initial = read_json(path)
    if not initial:
        raise ValueError("Job does not exist")
    with lock(config.state / f"{initial['dataset']}.enqueue.lock"):
        job = read_json(path)

    def update(stage: str) -> None:
        message = {
            "statscan_checking": "Checking Statistics Canada data.",
            "statscan_downloading": "Downloading Statistics Canada monthly averages.",
            "statscan_validating": "Validating Statistics Canada monthly averages.",
            "statscan_loading": "Saving Statistics Canada monthly averages.",
        }.get(stage, stage.capitalize())
        job.update(stage=stage, status="running", heartbeat_at=now(), message=message)
        atomic_json(path, job)
        print(__import__("json").dumps({"job": identifier, "stage": stage, "at": now()}), flush=True)

    def update_flyer(event: dict) -> None:
        timestamp = now()
        job.update(
            stage=event["stage"],
            status="running",
            heartbeat_at=timestamp,
            message=event["message"],
            progress={**event, "updated_at": timestamp},
        )
        if job["dataset"] == "enrichment":
            job["analysis"] = {
                k: event.get(k)
                for k in [
                    "week",
                    "total",
                    "completed",
                    "checked",
                    "flagged",
                    "errors",
                    "cache_hits",
                    "elapsed_seconds",
                    "remaining_seconds",
                    "current_item",
                    "skipped_count",
                ]
            }
            job["analysis"]["outcome"] = event["stage"]
        job["events"] = [
            *job.get("events", []),
            {
                "at": timestamp,
                "stage": event["stage"],
                "message": event["message"],
                **(
                    {k: event[k] for k in ("item_id", "name", "merchant") if k in event}
                    if job["dataset"] == "enrichment"
                    else {}
                ),
            },
        ][-30:]
        atomic_json(path, job)
        if job["dataset"] != "enrichment":
            print(__import__("json").dumps({"job": identifier, **event, "at": timestamp}), flush=True)

    def cancelled():
        return path.with_suffix(".cancel").exists()

    try:
        if job["dataset"] == "enrichment":
            import signal

            def interrupted(_signal, _frame):
                raise KeyboardInterrupt

            signal.signal(signal.SIGTERM, interrupted)
        update("checking")
        result = execute(
            config,
            job["dataset"],
            job.get("force", False),
            progress=update,
            flyer_progress=update_flyer,
            **({"flyer_ids": job["flyer_ids"]} if "flyer_ids" in job else {}),
            **(
                {"cancelled": cancelled, "analysis_action": job.get("analysis_action", "auto")}
                | ({"analysis_selection": job["analysis_selection"]} if "analysis_selection" in job else {})
                | ({"analysis_recovery": job["analysis_recovery"]} if "analysis_recovery" in job else {})
                | (
                    {"item_id": job["analysis_item_id"], "item_key": job.get("analysis_item_key")}
                    if job.get("analysis_item_id") is not None
                    else {}
                )
                if job["dataset"] == "enrichment"
                else {}
            ),
        )
        job.update(
            status="cancelled"
            if result.get("enrichment_status") == "cancelled"
            else "failed"
            if result.get("matching_error") or result.get("enrichment_status") == "failed"
            else "done",
            stage="cancelled"
            if result.get("enrichment_status") == "cancelled"
            else "failed"
            if result.get("matching_error") or result.get("enrichment_status") == "failed"
            else "done",
            result=result,
            message=result["message"],
            finished_at=now(),
        )
    except (Exception, KeyboardInterrupt) as error:
        from grocery_pipeline.enrichment.errors import SetupError

        stopped = job["dataset"] == "enrichment" and cancelled()
        job.update(
            status="cancelled" if stopped else "failed",
            stage="cancelled" if stopped else "failed",
            message="Analysis cancelled. Completed results are saved." if stopped else str(error),
            finished_at=now(),
        )
        if job["dataset"] == "enrichment" and isinstance(error, SetupError):
            job["result"] = {"code": error.code}
    atomic_json(path, job)
    # Completed jobs/logs have bounded retention; active jobs are never pruned.
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    for old in (config.state / "jobs").glob("*.json"):
        record = read_json(old, {})
        if (
            record.get("status") in ["done", "failed", "cancelled"]
            and datetime.fromisoformat(record["finished_at"]) < cutoff
        ):
            old.unlink(missing_ok=True)
            old.with_suffix(".log").unlink(missing_ok=True)
            old.with_suffix(".cancel").unlink(missing_ok=True)
    return job
