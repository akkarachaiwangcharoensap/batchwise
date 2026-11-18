"""Resumable weekly OCR -> CPU text model proposals; no source/benchmark writes."""

from __future__ import annotations

from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import uuid
import requests
from zoneinfo import ZoneInfo

from grocery_pipeline.common.config import Config, number
from grocery_pipeline.common.db import atomic_json, digest, lock, now, read_json
from grocery_pipeline.categories import CATEGORIES
from grocery_pipeline.enrichment.capture import (
    VERSION as CAPTURE_VERSION,
    capture,
    image_valid,
    source_inventory,
)
from grocery_pipeline.enrichment.control import Cancellation, check_cancelled
from grocery_pipeline.enrichment.eligibility import VERSION as POLICY_VERSION, exclusion
from grocery_pipeline.enrichment.history import identity, record as record_history
from grocery_pipeline.enrichment.extract import (
    SCHEMA,
    TEXT_PROMPT,
    ocr,
    text_extract,
    validate,
    validate_evidence,
    bundle,
    reconcile_fields,
    RECONCILIATION_VERSION,
)
from grocery_pipeline.enrichment.runtime import ASSETS, assets_for, sha256, vision_server, verified_binary
from grocery_pipeline.enrichment.errors import (
    SetupError,
    FatalAnalysisError,
    critical_error,
    stop_message,
    capture_message,
)

VERSION = "weekly-produce-ocr-text-2"
BATCH_SIZE = 16


def day(value: str | None) -> str | None:
    if not value:
        return None
    try:
        if len(value) == 10:
            return datetime.strptime(value, "%Y-%m-%d").date().isoformat()
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return (
            instant.replace(tzinfo=instant.tzinfo or timezone.utc)
            .astimezone(ZoneInfo("America/Toronto"))
            .date()
            .isoformat()
        )
    except ValueError:
        return None


def weekly_inventory(
    database: Path, instant: datetime | None = None, item_id: int | None = None
) -> tuple[str, list[dict]]:
    today = (instant or datetime.now(timezone.utc)).astimezone(ZoneInfo("America/Toronto")).date()
    start = today - timedelta(days=(today.weekday() - 3) % 7)
    end = (start + timedelta(days=6)).isoformat()
    rows = []
    for item in source_inventory(database, [item_id] if item_id is not None else None):
        first, last = day(item["valid_from"]), day(item["valid_to"])
        # Same open-ended-date semantics and item-date overrides as Current flyers.
        if item_id is not None or (
            (first is None or first <= end)
            and (last is None or last >= start.isoformat())
            and (first is None or last is None or first <= last)
        ):
            rows.append(item)
    return start.isoformat(), rows


def runtime_dir(config: Config) -> Path:
    return Path(os.environ.get("ENRICHMENT_RUNTIME_DIR", config.state / "enrichment-runtime")).resolve()


def category_overrides() -> dict[str, str]:
    """Read the same curated category corrections used by Browse, without writing them."""
    file = Path(os.environ.get("FLYER_CATEGORY_OVERRIDES", "data/curated/item-categories.json"))
    if not file.exists():
        return {}
    if file.stat().st_size > 10_000_000:
        raise ValueError("Category corrections exceed the supported size.")
    data = json.loads(file.read_text())
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("entries"), list):
        raise ValueError("Invalid category correction seed.")
    if len(data["entries"]) > 10000:
        raise ValueError("Too many category corrections.")
    result = {}
    for entry in data["entries"]:
        if (
            not isinstance(entry, dict)
            or not isinstance(entry.get("key"), str)
            or len(entry["key"]) > 4096
            or entry["key"] in result
            or not isinstance(entry.get("category"), str)
            or entry.get("category") not in CATEGORIES
            or not isinstance(entry.get("updated_at"), str)
        ):
            raise ValueError("Invalid category correction entry.")
        key = json.loads(entry["key"])
        if (
            not isinstance(key, list)
            or len(key) != 7
            or any(v is not None and not isinstance(v, str) for v in key)
        ):
            raise ValueError("Invalid category correction identity.")
        result[entry["key"]] = entry["category"]
    return result


def preflight(runtime: Path) -> dict:
    tesseract_binary = os.environ.get("ENRICHMENT_TESSERACT", "tesseract")
    if not shutil.which(tesseract_binary):
        raise SetupError(
            "tesseract_missing", "Install Tesseract or configure ENRICHMENT_TESSERACT, then retry."
        )
    if not shutil.which("node"):
        raise SetupError(
            "chromium_missing", "Install Node.js and Playwright Chromium, then retry weekly analysis."
        )
    assets = assets_for()
    verified = read_json(runtime / "verified-runtime.json", {})
    try:
        verified_binary(runtime)
    except ValueError as error:
        raise SetupError(
            "runtime_missing", "Run npm run enrichment:setup to install the local CPU runtime."
        ) from error
    for name, _url, checksum, _size in [assets[1], *ASSETS[3:]]:
        if not (runtime / name).is_file() or sha256(runtime / name) != checksum:
            raise SetupError(
                "runtime_missing",
                "Run npm run enrichment:setup to verify the model and English/French OCR data.",
            )
    tesseract = subprocess.check_output([tesseract_binary, "--version"], text=True, timeout=10).splitlines()[
        0
    ]
    # Browser availability is checked before creating a weekly snapshot, without launching it.
    result = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            "import{chromium}from'@playwright/test';import{existsSync}from'node:fs';process.exit(existsSync(chromium.executablePath())?0:1)",
        ],
        capture_output=True,
        timeout=15,
    )
    if result.returncode:
        raise SetupError("chromium_missing", "Run npx playwright install chromium before weekly analysis.")
    return {
        "version": VERSION,
        "model_sha256": assets[1][2],
        "binary_sha256": verified["binary_sha256"],
        "ocr_assets": [a[2] for a in ASSETS[3:]],
        "tesseract": tesseract,
        "prompt_hash": digest([TEXT_PROMPT, SCHEMA]),
        "text_only": True,
        "threads": int(number("ENRICHMENT_THREADS", 2, 1, 4)),
    }


def cache_read(file: Path, key: str) -> dict | None:
    try:
        cached = read_json(file, {})
        if not isinstance(cached, dict):
            return None
        value = cached.get("value", {})
        if not isinstance(value, dict):
            return None
        if cached.get("key") == key and digest(value) == cached.get("sha256"):
            validate(value["fields"])
            if isinstance(value.get("ocr", {}).get("text"), str):
                return value
    except (ValueError, KeyError, TypeError):
        pass
    return None


def run_weekly(
    config: Config,
    progress=lambda _: None,
    *,
    cancelled=lambda: False,
    action="auto",
    item_id=None,
    item_key=None,
) -> dict:
    if item_id is not None and (
        type(item_id) is not int or item_id < 1 or not isinstance(item_key, str) or len(item_key) > 4096
    ):
        raise ValueError("A valid item identity is required for item analysis.")
    with Cancellation(cancelled):
        return _run_weekly(
            config, progress, cancelled=cancelled, action=action, item_id=item_id, item_key=item_key
        )


def _run_weekly(config, progress, *, cancelled, action, item_id=None, item_key=None):
    if action not in {"auto", "start", "resume", "restart"}:
        raise ValueError("Unknown analysis action.")
    runtime = runtime_dir(config)
    check_cancelled()
    settings = {
        **preflight(runtime),
        "capture_adapter": CAPTURE_VERSION,
        "policy_version": POLICY_VERSION,
        "categories": ["produce"],
    }
    check_cancelled()
    history_root = config.state / "enrichment"
    root = history_root / "item-runs" / str(item_id) if item_id is not None else history_root
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with lock(history_root / "weekly.lock", blocking=False):
        week, inventory = weekly_inventory(config.flyer, item_id=item_id)
        if item_id is not None and (len(inventory) != 1 or identity(inventory[0]) != item_key):
            return {
                "message": "This offer changed. Reload it before analyzing.",
                "enrichment_status": "failed",
                "code": "resume_item_changed",
            }
        corrections = category_overrides()
        inputs, skipped = [], []
        outside_scope = 0
        for item in inventory:
            if corrections.get(identity(item), item["category"]) != "produce":
                outside_scope += 1
                continue
            reason = exclusion(item)
            if reason:
                skipped.append(
                    {
                        "item_id": item["item_id"],
                        "name": item["name"],
                        "merchant": item["merchant"],
                        "reason": reason,
                    }
                )
                record_history(
                    history_root,
                    item,
                    "selection",
                    "skipped",
                    result={"status": "skipped", "code": reason},
                    message="Excluded promotional text, flyer annotation or unsupported item link; OCR was not run.",
                )
            else:
                inputs.append(item)
        basis = digest(
            [
                str(config.flyer.resolve()),
                week,
                settings,
                POLICY_VERSION,
                [it["fingerprint"] for it in inputs],
            ]
            + ([["item", item_id]] if item_id is not None else [])
        )
        latest = read_json(root / "latest.json", {})
        old_snapshot = latest.get("snapshot", "")
        import re

        saved = (
            read_json(root / old_snapshot / "report.json", {})
            if re.fullmatch(r"[a-f0-9]{64}", old_snapshot)
            else {}
        )
        if action == "resume" and saved.get("basis") != basis:
            return {
                "message": "This offer or its analysis settings changed. Reload the item and analyze it again."
                if item_id is not None
                else "The weekly offers, categories or extraction policy changed. Restart analysis to use the current produce-only scope.",
                "enrichment_status": "failed",
                "code": "resume_item_changed" if item_id is not None else "resume_source_changed",
            }
        if action in {"start", "restart"}:
            snapshot = digest([basis, str(uuid.uuid4())])
        elif saved.get("basis") == basis:
            snapshot = old_snapshot
        else:
            snapshot = basis
        directory = root / snapshot
        directory.mkdir(mode=0o700, exist_ok=True)
        file = directory / "report.json"
        previous = read_json(file, {})
        report = {
            "version": VERSION,
            "snapshot": snapshot,
            "basis": basis,
            **({"item_id": item_id} if item_id is not None else {}),
            "policy_version": POLICY_VERSION,
            "skipped": skipped,
            "skipped_count": len(skipped) + outside_scope,
            "excluded_non_produce_count": outside_scope,
            "inventory_count": len(inventory),
            "action": action,
            "week": week,
            "week_end": (datetime.fromisoformat(week) + timedelta(days=6)).date().isoformat(),
            "settings": settings,
            "started_at": previous.get("started_at", now()),
            "session_started_at": now(),
            "status": "running",
            "total": len(inputs),
            "flyers": len({it["source_flyer_id"] for it in inputs}),
            "items": [],
            "batches": previous.get("batches", {}),
            "automatic_population_allowed": False,
            "independent_category_accuracy": None,
            "reference_precision": None,
            "review_required": True,
        }
        atomic_json(root / "latest.json", {"snapshot": snapshot})
        started = time.monotonic()
        settled = 0
        cache_hits = 0
        paused = False
        failure = None
        failure_code = None
        current_item = None
        last_event = None

        def emit(stage, message):
            nonlocal last_event
            done = len(report["items"])
            errors = sum(r["status"] == "failed" for r in report["items"])
            flagged = sum(r["status"] == "needs_review" for r in report["items"])
            excluded_live = sum(r["status"] == "skipped" for r in report["items"])
            elapsed = round(time.monotonic() - started, 1)
            value = {
                "stage": stage,
                "message": message,
                "week": week,
                "total": len(inputs),
                "skipped_count": len(skipped) + outside_scope,
                "completed": done,
                "errors": errors,
                "flagged": flagged,
                "checked": done - errors - flagged - excluded_live,
                "cache_hits": cache_hits,
                "elapsed_seconds": elapsed,
                "remaining_seconds": round(elapsed / (settled - cache_hits) * (len(inputs) - done))
                if settled > cache_hits
                else None,
                "snapshot": snapshot,
                "current_item": current_item,
            }
            report.update(progress=value, updated_at=now(), skipped_count=len(skipped) + outside_scope)
            # Keep the polled index small even for thousands of offers. Each complete
            # record is independently atomic; downloads assemble the full records.
            atomic_json(file, {k: v for k, v in report.items() if k != "items"})
            event = {"at": now(), "stage": stage, "message": message}
            if current_item:
                event["item_id"] = current_item["item_id"]
            signature = (stage, message)
            if signature != last_event:
                with (directory / "events.jsonl").open("a") as output:
                    output.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")
                last_event = signature
            progress(value)

        emit(
            "inventory",
            f"Selected one offer: {inventory[0]['name']} · {inventory[0]['merchant']}."
            if item_id is not None and inputs
            else f"Selected {len(inputs)} produce offers across {report['flyers']} flyers for {week} to {report['week_end']}; excluded {outside_scope} non-produce/unclassified entries and skipped {len(skipped)} promotion/annotation or unsupported-link entries.",
        )
        # Per-flyer bounded batches keep legacy pilot inventory caps intact.
        groups: dict[str, list[dict]] = {}
        for item in inputs:
            groups.setdefault(item["source_flyer_id"], []).append(item)
        batches = [
            group[i : i + BATCH_SIZE] for group in groups.values() for i in range(0, len(group), BATCH_SIZE)
        ]
        try:
            for batch in batches:
                check_cancelled()
                current_item = None
                signature = digest([it["fingerprint"] for it in batch])
                identifier = report["batches"].setdefault(signature, str(uuid.uuid4()))
                emit("capture", f"Opening source offers for {batch[0]['merchant']} ({len(batch)} offers).")

                by_id = {it["item_id"]: it for it in batch}

                def captured(value):
                    nonlocal current_item
                    check_cancelled()
                    item = by_id.get(value.get("item_id"))
                    if not item:
                        return
                    current_item = {
                        **{k: item[k] for k in ["item_id", "name", "merchant"]},
                        "source_url": item["item_url"],
                    }
                    label = f"{item['name']} · {item['merchant']}"
                    if value.get("kind") == "progress" and value.get("stage") == "opening":
                        record_history(history_root, item, "capture", "running")
                        emit("capture", f"Opening original offer: {label}.")
                    elif value.get("kind") == "result":
                        outcome = "succeeded" if value.get("status") == "captured" else "failed"
                        record_history(
                            history_root,
                            item,
                            "capture",
                            outcome,
                            message=capture_message(value.get("code")) if outcome == "failed" else None,
                        )
                        emit(
                            "capture",
                            f"Source page {'captured' if outcome == 'succeeded' else 'failed'}: {label}.",
                        )

                manifest = capture(
                    config.flyer,
                    directory / "captures",
                    identifier=identifier,
                    selected=batch,
                    retry_failed=True,
                    timeout=30,
                    progress=captured,
                    log_events=False,
                )
                check_cancelled()
                evidence_dir = directory / "captures" / identifier
                if manifest["status"] == "cancelled":
                    paused = True
                    break
                if manifest.get("error"):
                    print(
                        json.dumps({"stage": "capture_runtime_error", "error": manifest["error"]}), flush=True
                    )
                    raise FatalAnalysisError("capture_runtime_failed")
                # Capture returns only after Chromium has exited. Load one model per batch.
                with ExitStack() as stack:
                    server = None
                    for item in manifest["items"]:
                        check_cancelled()
                        current_item = {
                            **{k: item[k] for k in ["item_id", "name", "merchant"]},
                            "source_url": item["item_url"],
                        }
                        label = f"{item['name']} · {item['merchant']}"
                        record = {
                            k: item[k]
                            for k in [
                                "key",
                                "fingerprint",
                                "item_id",
                                "name",
                                "merchant",
                                "source_dates",
                                "item_url",
                            ]
                        }
                        record.update(
                            review_required=True,
                            numeric_eligible=False,
                            confidence="unverified",
                            category_accuracy=None,
                        )
                        item_fatal = None
                        try:
                            image_ready = item["status"] == "captured" and image_valid(evidence_dir, item)
                        except Exception as error:
                            fatal = (
                                None
                                if isinstance(error, (FileNotFoundError, PermissionError))
                                else critical_error(error)
                            )
                            if fatal:
                                raise fatal from error
                            image_ready = False
                        if item.get("code") == "non_product_offer":
                            record.update(status="skipped", code="live_non_product_offer", phase="capture")
                            skipped.append(
                                {
                                    "item_id": item["item_id"],
                                    "name": item["name"],
                                    "merchant": item["merchant"],
                                    "reason": "live_non_product_offer",
                                }
                            )
                        elif not image_ready:
                            record.update(
                                status="failed",
                                code=item.get("code", "capture_failed")
                                if item["status"] != "captured"
                                else "invalid_capture_evidence",
                                phase="capture",
                            )
                        elif item.get("review", {}).get("decision") == "rejected":
                            record.update(status="failed", code="capture_rejected", phase="capture")
                        else:
                            record["evidence"] = {
                                "capture_run": identifier,
                                "screenshots": bundle(item),
                                "source_fingerprint": item["fingerprint"],
                            }
                            try:
                                cache_key = digest([settings, item["fingerprint"], bundle(item)])
                                cache_file = directory / "cache" / (cache_key + ".json")
                                value = cache_read(cache_file, cache_key)
                                if value:
                                    cache_hits += 1
                                else:
                                    record_history(history_root, item, "ocr", "running")
                                    emit("ocr", f"Reading offer text: {label}.")
                                    text_key = digest(
                                        [
                                            item["fingerprint"],
                                            bundle(item),
                                            settings["ocr_assets"],
                                            settings["tesseract"],
                                        ]
                                    )
                                    text_file = directory / "ocr" / (text_key + ".json")
                                    text_cache = read_json(text_file, {})
                                    if text_cache.get("key") == text_key and digest(
                                        text_cache.get("value")
                                    ) == text_cache.get("sha256"):
                                        text = text_cache["value"]
                                    else:
                                        try:
                                            text = ocr(
                                                [evidence_dir / p["screenshot"] for p in bundle(item)],
                                                runtime,
                                                30,
                                            )
                                        except FileNotFoundError as error:
                                            raise SetupError(
                                                "tesseract_missing", "Tesseract is unavailable."
                                            ) from error
                                        atomic_json(
                                            text_file,
                                            {"key": text_key, "value": text, "sha256": digest(text)},
                                        )
                                    check_cancelled()
                                    record["ocr"] = text
                                    record_history(history_root, item, "ocr", "succeeded")
                                    if not text["text"].strip() or len(text["text"]) > 6000:
                                        result = {
                                            "status": "invalid_output",
                                            "reason": "OCR is empty or exceeds the model context budget.",
                                        }
                                    else:
                                        emit(
                                            "llm",
                                            f"Classifying and extracting: {label}.",
                                        )
                                        record_history(history_root, item, "llm", "running")
                                        check_cancelled()
                                        if server is None:
                                            try:
                                                server = stack.enter_context(
                                                    vision_server(runtime, text_only=True)
                                                )
                                            except Exception as error:
                                                check_cancelled()
                                                print(
                                                    json.dumps(
                                                        {"stage": "runtime_start_error", "error": str(error)}
                                                    ),
                                                    flush=True,
                                                )
                                                raise (
                                                    critical_error(error)
                                                    or FatalAnalysisError("runtime_start_failed")
                                                ) from error
                                        result = text_extract(text["text"], server)
                                        check_cancelled()
                                    if result["status"] != "extracted":
                                        record.update(
                                            status="failed",
                                            code="invalid_model_output",
                                            phase="llm",
                                            reason=result.get("reason"),
                                            raw_result=result.get("raw", "")[:10000],
                                        )
                                        value = None
                                    else:
                                        fields = validate(result["fields"])
                                        value = {
                                            "fields": fields,
                                            "ocr": text,
                                            "issues": validate_evidence(fields, text["text"], item),
                                            "evidence": {
                                                "capture_run": identifier,
                                                "screenshots": bundle(item),
                                                "source_fingerprint": item["fingerprint"],
                                            },
                                            "extracted_at": now(),
                                        }
                                if value:
                                    # Reconcile both fresh and older cached outputs against the
                                    # current verified capture, retaining the original model fields.
                                    model_fields = validate(value.get("model_fields", value["fields"]))
                                    fields, origins = reconcile_fields(
                                        model_fields, value["ocr"]["text"], item
                                    )
                                    value = {
                                        **value,
                                        "model_fields": model_fields,
                                        "fields": fields,
                                        "field_origins": origins,
                                        "reconciliation_version": RECONCILIATION_VERSION,
                                        "issues": validate_evidence(fields, value["ocr"]["text"], item),
                                    }
                                    atomic_json(
                                        cache_file,
                                        {"key": cache_key, "value": value, "sha256": digest(value)},
                                    )
                                    record.update(
                                        value, status="needs_review" if value["issues"] else "checks_passed"
                                    )
                            except requests.Timeout:
                                check_cancelled()
                                # An abandoned HTTP request can still be generating or queued.
                                stack.close()
                                server = None
                                record.update(
                                    status="failed",
                                    code="inference_timeout",
                                    phase="llm",
                                    reason="CPU model exceeded the per-offer time limit. Increase ENRICHMENT_INFERENCE_SECONDS if needed; Resume retries this offer.",
                                )
                                emit(
                                    "llm_timeout",
                                    f"{label}: CPU inference timed out; recycling the model before the next offer. Saved evidence retained.",
                                )
                            except Exception as error:
                                check_cancelled()
                                print(
                                    json.dumps(
                                        {
                                            "stage": "item_error",
                                            "item_id": item["item_id"],
                                            "error": str(error),
                                        }
                                    ),
                                    flush=True,
                                )
                                item_fatal = critical_error(error)
                                if isinstance(error, requests.RequestException) and server is not None:
                                    stack.close()
                                    server = None
                                record.update(
                                    status="failed",
                                    code=item_fatal.code
                                    if item_fatal
                                    else "ocr_timeout"
                                    if isinstance(error, subprocess.TimeoutExpired)
                                    else "extraction_error",
                                    phase="ocr_or_llm",
                                    reason=stop_message(item_fatal.code)
                                    if item_fatal
                                    else "Offer extraction failed. Saved evidence is retained; Resume retries this offer.",
                                )
                        if record["status"] == "failed" and record.get("phase") == "capture":
                            record["reason"] = capture_message(record.get("code"))
                        record["processed_at"] = now()
                        outcome = (
                            "skipped"
                            if record["status"] == "skipped"
                            else "failed"
                            if record["status"] == "failed"
                            else "succeeded"
                        )
                        record_history(
                            history_root,
                            item,
                            "selection"
                            if outcome == "skipped"
                            else "capture"
                            if record.get("phase") == "capture"
                            else "validation",
                            outcome,
                            result=record,
                            message="Original item page identifies non-product content; OCR was not run."
                            if outcome == "skipped"
                            else "Critical worker error; analysis must stop."
                            if item_fatal
                            else record["reason"]
                            + (" Continuing with the remaining offers." if item_id is None else "")
                            if outcome == "failed" and record.get("phase") == "capture"
                            else "Offer extraction failed; continuing with the remaining offers."
                            if outcome == "failed"
                            else f"{len(record['issues'])} validation issue(s); human review required."
                            + (
                                " Evidence corrections: " + ", ".join(record["field_origins"]) + "."
                                if record.get("field_origins")
                                else ""
                            ),
                        )
                        atomic_json(directory / "items" / (item["key"] + ".json"), record)
                        report["items"].append(record)
                        settled += 1
                        emit(
                            "capture" if record.get("phase") == "capture" else "validation",
                            f"{label}: {record['reason']}"
                            + (" Continuing with the remaining offers." if item_id is None else "")
                            if outcome == "failed" and record.get("phase") == "capture"
                            else f"{label}: {'skipped non-product content' if outcome == 'skipped' else 'critical worker error; stopping analysis' if item_fatal else 'extraction failed; continuing with remaining offers' if outcome == 'failed' else 'extracted, review needed' if record['issues'] else 'extracted, evidence checks passed'}.",
                        )
                        if item_fatal:
                            raise item_fatal
                    if server is not None:
                        report["runtime"] = server[2]
                if paused or failure:
                    break
        except KeyboardInterrupt:
            paused = True
            if current_item:
                interrupted = next((it for it in inputs if it["item_id"] == current_item["item_id"]), None)
                if interrupted:
                    record_history(
                        history_root,
                        interrupted,
                        "cancelled" if cancelled() else "paused",
                        "cancelled" if cancelled() else "paused",
                    )
        except Exception as error:
            # Preserve individual successes and sanitized public status; private log has error detail.
            failure = str(error)
            fatal = critical_error(error)
            failure_code = fatal.code if fatal else "analysis_failed"
            print(json.dumps({"stage": "weekly_error", "error": failure}), flush=True)
        report.update(
            status="failed"
            if failure
            else "cancelled"
            if cancelled()
            else "paused"
            if paused
            else "partial"
            if any(r["status"] == "failed" for r in report["items"])
            else "done",
            finished_at=now(),
        )
        message = (
            stop_message(failure_code)
            if failure
            else "Analysis cancelled. Completed results are saved; Resume continues the remaining offers."
            if cancelled()
            else "Session paused; click Resume to process the remaining offers."
            if paused
            else "This offer is not eligible for AI analysis. Check its category and original offer link."
            if item_id is not None and not inputs
            else "No eligible Produce offers were found for this shopping week. Non-produce items were excluded."
            if not inputs
            else "Item analysis couldn't extract details. Saved work is kept; Resume retries this offer."
            if item_id is not None and any(r["status"] == "failed" for r in report["items"])
            else "Item analysis finished. Review the suggested details below."
            if item_id is not None
            else f"Weekly analysis finished with {report['progress']['errors']} failed offers. Completed proposals are saved; Resume retries failed offers."
            if any(r["status"] == "failed" for r in report["items"])
            else "Weekly analysis finished. Download results to review proposals and failed items."
        )
        current_item = None
        emit(report["status"], message)
        return {
            "message": message,
            "enrichment_status": report["status"],
            **({"code": failure_code} if failure_code else {}),
            "snapshot": snapshot,
            "progress": report["progress"],
        }
