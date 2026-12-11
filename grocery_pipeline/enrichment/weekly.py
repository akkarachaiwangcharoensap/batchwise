"""Shared weekly/individual capture, OCR, small-model and verified application worker."""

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
from grocery_pipeline.common.identity import IDENTITIES, product_identity
from grocery_pipeline.common.db import atomic_json, digest, lock, now, read_json
from grocery_pipeline.categories import CATEGORIES
from grocery_pipeline.enrichment.capture import (
    VERSION as CAPTURE_VERSION,
    capture,
    image_valid,
    run_dir,
    source_inventory,
)
from grocery_pipeline.enrichment.control import Cancellation, check_cancelled
from grocery_pipeline.enrichment import checkpoints
from grocery_pipeline.enrichment import clarification as clarification_policy
from grocery_pipeline.enrichment.recovery import RecoveryConflict, locate, saved_clarifications
from grocery_pipeline.enrichment.application import (
    VERSION as VALIDATION_VERSION,
    candidates as application_candidates,
    verified_identity,
)
from grocery_pipeline.product_details import apply_analysis, replacement_start
from grocery_pipeline.enrichment.reference import (
    VERSION as REFERENCE_VERSION,
    classify_reference,
    resolve_reference,
    shortlist,
    verified_capture,
)
from grocery_pipeline.enrichment.eligibility import (
    VERSION as POLICY_VERSION,
    ANALYSIS_SCOPE,
    ANALYSIS_CATEGORIES,
    active_dates,
    exclusion,
)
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

VERSION = "weekly-evidence-ocr-text-3"
BATCH_SIZE = 16


class OfferOutOfScope(Exception):
    pass


def require_current(config, item, allowed_categories=ANALYSIS_CATEGORIES):
    if reason := current_exclusion(config, item, allowed_categories):
        raise OfferOutOfScope(reason)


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
    rows = []
    for item in source_inventory(database, [item_id] if item_id is not None else None):
        if active_dates(item, instant):
            rows.append(item)
    return start.isoformat(), rows


def runtime_dir(config: Config) -> Path:
    return Path(os.environ.get("ENRICHMENT_RUNTIME_DIR", config.state / "enrichment-runtime")).resolve()


def category_overrides(*, entries=False) -> dict:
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
        result[entry["key"]] = entry if entries else entry["category"]
    return result


def scope_categories(config):
    file = config.state / "product-details.json"
    if file.exists() and file.stat().st_size > 10_000_000:
        raise ValueError("Product correction storage is full.")
    return read_json(file, {}).get("offers", {}), category_overrides(entries=True)


def analysis_category(config, item, categories=None):
    """Use the same correction precedence as the canonical web item."""
    offers, seeds = categories if categories is not None else scope_categories(config)
    key = identity(item)
    entry = offers.get(key, {})
    # A changed source revision invalidates saved product corrections.
    price_key = json.loads(entry.get("price_key", "[]"))
    if entry.get("source_hash") != item.get("content_hash") or price_key[:2] != [key, item.get("price")]:
        entry = {}
    fields = {**entry.get("ai", {}), **entry.get("manual", {})}
    seed = seeds.get(key)
    if seed and entry.get("replaced", {}).get("category") == seed:
        seed = None
    specific = product_identity(fields.get("name", item["name"]), fields.get("brand", item.get("brand")))
    category = (
        (seed or {}).get("category")
        or fields.get("category")
        or (specific or {}).get("category")
        or item["category"]
    )
    return category


def analysis_exclusion(config, item, categories=None, allowed_categories=ANALYSIS_CATEGORIES):
    if analysis_category(config, item, categories) not in allowed_categories:
        return "unsupported_category"
    if not active_dates(item):
        return "inactive_flyer"
    return exclusion(item)


def current_exclusion(config, item, allowed_categories=ANALYSIS_CATEGORIES):
    rows = source_inventory(config.flyer, [item["item_id"]])
    if len(rows) != 1 or rows[0]["fingerprint"] != item["fingerprint"]:
        return "source_changed"
    return analysis_exclusion(config, rows[0], allowed_categories=allowed_categories)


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
    profile = text_model(runtime)
    assets = assets_for(profile)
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
                f"Run npm run enrichment:setup -- --model {profile} to verify the model and English/French OCR data.",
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
        "model_profile": profile,
        "binary_sha256": verified["binary_sha256"],
        "ocr_assets": [a[2] for a in ASSETS[3:]],
        "tesseract": tesseract,
        "prompt_hash": digest([TEXT_PROMPT, SCHEMA]),
        "text_only": True,
        "threads": int(number("ENRICHMENT_THREADS", 2, 1, 4)),
    }


def text_model(runtime: Path) -> str:
    profile = os.environ.get("ENRICHMENT_TEXT_MODEL", "auto")
    if profile == "auto":
        return "smol500m"
    if profile not in {"smol500m", "qwen2b"}:
        raise SetupError("runtime_missing", "Set ENRICHMENT_TEXT_MODEL to auto, qwen2b or smol500m.")
    return profile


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
    selection=None,
    recovery=None,
) -> dict:
    if item_id is not None and (
        type(item_id) is not int or item_id < 1 or not isinstance(item_key, str) or len(item_key) > 4096
    ):
        raise ValueError("A valid item identity is required for item analysis.")
    with Cancellation(cancelled):
        return _run_weekly(
            config,
            progress,
            cancelled=cancelled,
            action=action,
            item_id=item_id,
            item_key=item_key,
            selection=selection,
            recovery=recovery,
        )


def _run_weekly(
    config, progress, *, cancelled, action, item_id=None, item_key=None, selection=None, recovery=None
):
    if action not in {"auto", "start", "resume", "restart"}:
        raise ValueError("Unknown analysis action.")
    runtime = runtime_dir(config)
    check_cancelled()
    history_root = config.state / "enrichment"
    root = history_root / "item-runs" / str(item_id) if item_id is not None else history_root
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with lock(history_root / "weekly.lock", blocking=False):
        latest = read_json(root / "latest.json", {})
        old_snapshot = latest.get("snapshot", "")
        import re

        saved = (
            read_json(root / old_snapshot / "report.json", {})
            if re.fullmatch(r"[a-f0-9]{64}", old_snapshot)
            else {}
        )
        fresh_clarification = bool(recovery and recovery.get("fresh"))
        if (
            recovery is not None
            and not fresh_clarification
            and (action != "resume" or recovery.get("snapshot") != old_snapshot)
        ):
            return {
                "message": "The saved analysis changed. Reload before retrying this product.",
                "enrichment_status": "failed",
                "code": "resume_item_changed",
            }
        target_id = recovery["item_id"] if recovery else None
        targeted_resume = recovery is not None and not fresh_clarification
        from grocery_pipeline.enrichment.selection import validate_selection

        if selection is None and action == "resume":
            selection = saved.get("selection")
        if selection is not None:
            if item_id is not None:
                raise ValueError("Selection applies only to weekly analysis.")
            selection = validate_selection(selection)
        allowed_categories = frozenset(selection["categories"]) if selection else ANALYSIS_CATEGORIES
        if targeted_resume:
            try:
                target, _, _, _, _, prior_record, draft = locate(
                    config, target_id, recovery["scope"], old_snapshot
                )
            except RecoveryConflict:
                target, prior_record, draft = {}, {}, {}
            if (
                not target
                or draft.get("revision", "") != recovery["revision"]
                or (draft and draft.get("source_fingerprint") != target["fingerprint"])
                or analysis_exclusion(config, target, allowed_categories=allowed_categories)
                or (selection and target["source_flyer_id"] not in selection["flyerIds"])
            ):
                return {
                    "message": "The offer or clarification changed. Reload before retrying.",
                    "enrichment_status": "failed",
                    "code": "resume_item_changed",
                }
            week, inventory = saved["week"], [target]
        else:
            week, inventory = weekly_inventory(config.flyer, item_id=item_id)
        if selection is not None and not targeted_resume:
            available = {item["source_flyer_id"] for item in inventory}
            if not set(selection["flyerIds"]) <= available:
                return {
                    "message": "Some selected flyers are no longer active. Reload the overview and choose again.",
                    "enrichment_status": "failed",
                    "code": "analysis_selection_unavailable",
                }
            inventory = [item for item in inventory if item["source_flyer_id"] in selection["flyerIds"]]
        if item_id is not None and not targeted_resume:
            inventory = source_inventory(config.flyer, [item_id])
        if item_id is not None and (len(inventory) != 1 or identity(inventory[0]) != item_key):
            return {
                "message": "This offer changed. Reload it before analyzing.",
                "enrichment_status": "failed",
                "code": "resume_item_changed",
            }
        if item_id is not None and (reason := analysis_exclusion(config, inventory[0])):
            return {
                "message": "AI analysis requires a supported grocery product from an active, non-expired flyer.",
                "enrichment_status": "failed",
                "code": reason,
            }
        if fresh_clarification:
            try:
                target, _, pending_snapshot, _, _, pending, clarification = locate(config, item_id)
            except RecoveryConflict:
                pending, pending_snapshot, clarification = {}, None, {}
            if (
                action != "restart"
                or not pending.get("fresh")
                or pending_snapshot != recovery["snapshot"]
                or not clarification.get("text")
                or clarification["revision"] != recovery["revision"]
                or clarification["source_fingerprint"] != target["fingerprint"]
            ):
                return {
                    "message": "The offer or clarification changed. Reload before retrying.",
                    "enrichment_status": "failed",
                    "code": "resume_item_changed",
                }
        corrections = category_overrides()
        categories = scope_categories(config)
        inputs, skipped = [], []
        outside_scope = 0
        for item in inventory:
            reason = analysis_exclusion(config, item, categories, allowed_categories)
            if reason == "unsupported_category":
                outside_scope += 1
                continue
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
        settings = {
            **(preflight(runtime) if inputs else {}),
            "capture_adapter": CAPTURE_VERSION,
            "policy_version": POLICY_VERSION,
            "categories": sorted(allowed_categories),
            "analysis_scope": ANALYSIS_SCOPE,
            **({"selection": selection} if selection is not None else {}),
            "identity_rules_hash": digest(IDENTITIES),
        }
        model_options = {"text_only": True}
        if settings.get("model_profile"):
            model_options["profile"] = settings["model_profile"]
        check_cancelled()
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
        if action == "resume" and not targeted_resume and saved.get("basis") != basis:
            return {
                "message": "This offer or its analysis settings changed. Reload the item and analyze it again."
                if item_id is not None
                else "The weekly offers or analysis settings changed. Restart analysis to use the current offers.",
                "enrichment_status": "failed",
                "code": "resume_item_changed" if item_id is not None else "resume_source_changed",
            }
        if action in {"start", "restart"}:
            snapshot = digest([basis, str(uuid.uuid4())])
        elif targeted_resume or saved.get("basis") == basis:
            snapshot = old_snapshot
        else:
            snapshot = basis
        directory = root / snapshot
        directory.mkdir(mode=0o700, exist_ok=True)
        file = directory / "report.json"
        previous = read_json(file, {})
        keep_manual = fresh_clarification or bool(previous.get("keep_manual_corrections"))
        replacement = (
            previous.get("replacement_start", replacement_start(config, item_id))
            if item_id is not None and not keep_manual and not targeted_resume
            else None
        )
        report = {
            "version": VERSION,
            "snapshot": snapshot,
            "basis": basis,
            **({"item_id": item_id} if item_id is not None else {}),
            **({"replacement_start": replacement} if item_id is not None else {}),
            **({"keep_manual_corrections": True} if keep_manual else {}),
            "policy_version": POLICY_VERSION,
            **({"selection": selection} if selection is not None else {}),
            "skipped": skipped,
            "skipped_count": len(skipped) + outside_scope,
            "excluded_non_produce_count": outside_scope,
            "excluded_category_count": outside_scope,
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
            "automatic_population_allowed": True,
            "independent_category_accuracy": None,
            "reference_precision": None,
            "review_required": True,
        }
        if fresh_clarification:
            atomic_json(directory / "clarifications" / (target["key"] + ".json"), clarification)
            atomic_json(
                directory / "clarifications" / "history" / (clarification["revision"] + ".json"),
                clarification,
            )
            # Publish a resumable basis before publishing the latest pointer.
            atomic_json(file, report)
        if targeted_resume:
            # The snapshot describes the original selection. Only the target is
            # run with today's settings and receives a new per-item checkpoint.
            report = {**previous, "action": action, "session_started_at": now(), "status": "running"}
            skipped = previous.get("skipped", [])
            outside_scope = previous.get("excluded_category_count", 0)
        catalog = checkpoints.catalog_basis(config)
        drafts = saved_clarifications(config, inputs[0] if len(inputs) == 1 else None)
        clarifications = {it["key"]: drafts.get(it["fingerprint"], {}) for it in inputs}
        if recovery is not None:
            target = next((it for it in inputs if it["item_id"] == target_id), None)
            if target is None or clarifications[target["key"]].get("revision", "") != recovery["revision"]:
                return {
                    "message": "The offer or clarification changed. Reload before retrying.",
                    "enrichment_status": "failed",
                    "code": "resume_item_changed",
                }
        atomic_json(root / "latest.json", {"snapshot": snapshot})
        retained = {}
        if targeted_resume:
            retained = {row["key"]: row for row in previous.get("items", [])}
            for path in (directory / "items").glob("*.json"):
                sibling = read_json(path)
                retained[sibling["key"]] = sibling
        reusable = set()
        for it in inputs:
            record = read_json(directory / "items" / (it["key"] + ".json"), {})
            if not record:
                record = next(
                    (value for value in previous.get("items", []) if value.get("item_id") == it["item_id"]),
                    {},
                )
            if record.get("fingerprint") == it["fingerprint"]:
                retained[it["key"]] = record
            if checkpoints.complete(
                record, it, settings, catalog, clarifications[it["key"]].get("revision", ""), directory
            ):
                reusable.add(it["key"])
        # A targeted retry must revisit its own review result, but never its siblings.
        if recovery:
            reusable.discard(target["key"])
        report["items"] = list(retained.values())
        started = time.monotonic()
        cache_hits = len(reusable)
        settled = sum(
            it["key"] in reusable or (target_id is not None and it["item_id"] != target_id) for it in inputs
        )

        def retain(record):
            retained[record["key"]] = record
            report["items"] = list(retained.values())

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
            skipped_count = outside_scope + len(
                {item["item_id"] for item in skipped}
                | {item["item_id"] for item in report["items"] if item["status"] == "skipped"}
            )
            elapsed = round(time.monotonic() - started, 1)
            value = {
                "stage": stage,
                "message": message,
                "week": week,
                "total": report["total"],
                "skipped_count": skipped_count,
                "completed": done,
                "errors": errors,
                "flagged": flagged,
                "checked": done - errors - flagged - excluded_live,
                "cache_hits": cache_hits,
                "elapsed_seconds": elapsed,
                "remaining_seconds": round(elapsed / (settled - cache_hits) * max(0, len(inputs) - settled))
                if settled > cache_hits
                else None,
                "snapshot": snapshot,
                "current_item": current_item,
            }
            report.update(progress=value, updated_at=now(), skipped_count=skipped_count)
            # Keep the polled index small even for thousands of offers. Each complete
            # record is independently atomic; downloads assemble the full records.
            if targeted_resume and previous.get("items"):
                # Older snapshots may have no standalone file for a sibling.
                atomic_json(file, report)
            else:
                atomic_json(file, {k: v for k, v in report.items() if k != "items"})
            event = {"at": now(), "stage": stage, "message": message}
            if current_item:
                event.update({k: current_item[k] for k in ("item_id", "name", "merchant")})
            signature = (stage, message)
            if signature != last_event:
                with (directory / "events.jsonl").open("a") as output:
                    output.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")
                last_event = signature
            progress(
                {
                    **value,
                    **({k: current_item[k] for k in ("item_id", "name", "merchant")} if current_item else {}),
                }
            )

        def skip_ineligible(item, reason):
            nonlocal settled
            settled += 1
            record = {k: item[k] for k in ["key", "fingerprint", "item_id", "name", "merchant", "item_url"]}
            record.update(
                status="skipped",
                category=analysis_category(config, item),
                code=reason,
                phase="selection",
                processed_at=now(),
            )
            if item_id is not None:
                record["analysis_snapshot"] = snapshot
            retain(record)
            atomic_json(directory / "items" / (item["key"] + ".json"), record)
            record_history(
                history_root,
                item,
                "selection",
                "skipped",
                result=record,
                message="Offer is no longer eligible for active grocery analysis.",
            )

        emit(
            "inventory",
            f"Selected one offer: {inventory[0]['name']} · {inventory[0]['merchant']}."
            if (item_id is not None or targeted_resume) and inputs
            else f"Selected {len(inputs)} offers across {report['flyers']} flyers for {week} to {report['week_end']}; skipped {len(skipped) + outside_scope} ineligible entries.",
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
                eligible = []
                for item in batch:
                    if item["key"] in reusable or (target_id is not None and item["item_id"] != target_id):
                        eligible.append(item)
                        continue
                    reason = current_exclusion(config, item, allowed_categories)
                    if reason:
                        skip_ineligible(item, reason)
                    else:
                        eligible.append(item)
                batch = eligible
                if not batch:
                    continue
                process_ids = {
                    it["item_id"]
                    for it in batch
                    if it["key"] not in reusable and (target_id is None or it["item_id"] == target_id)
                }
                if not process_ids:
                    continue
                current_item = None
                signature = digest([it["fingerprint"] for it in batch])
                if targeted_resume:
                    source_path = str(config.flyer.resolve())
                    signature = digest(["recovery", signature, CAPTURE_VERSION, source_path])
                    prior_capture = prior_record.get("evidence", {}).get("capture_run")
                    if prior_capture:
                        try:
                            manifest = read_json(
                                run_dir(directory / "captures", prior_capture) / "manifest.json", {}
                            )
                        except ValueError:
                            manifest = {}
                        if (
                            manifest.get("adapter") == CAPTURE_VERSION
                            and manifest.get("database") == source_path
                        ):
                            report["batches"][signature] = prior_capture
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
                            message=(
                                capture_message(value.get("code"))
                                if outcome == "failed"
                                else "Found the matching offer and saved flyer evidence."
                            ),
                        )
                        emit(
                            "capture",
                            f"Source page {'captured' if outcome == 'succeeded' else 'failed'}: {label}.",
                        )

                manifest = capture(
                    config.flyer,
                    directory / "captures",
                    identifier=identifier,
                    selected=[
                        {
                            **offer,
                            "allow_price_change": True,
                            "analysis_categories": sorted(allowed_categories),
                            "analysis_offer": {
                                "category": analysis_category(config, offer),
                                "valid_from": offer["valid_from"],
                                "valid_to": offer["valid_to"],
                                "flyer_valid_from": offer["flyer_from"],
                                "flyer_valid_to": offer["flyer_to"],
                            },
                        }
                        for offer in batch
                    ],
                    retry_failed=True,
                    timeout=30,
                    progress=captured,
                    log_events=False,
                    only_ids=process_ids,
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
                        if item["item_id"] not in process_ids:
                            continue
                        check_cancelled()
                        if reason := current_exclusion(config, by_id[item["item_id"]], allowed_categories):
                            skip_ineligible(by_id[item["item_id"]], reason)
                            continue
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
                        clarification = clarifications[item["key"]]
                        clarification_revision = clarification.get("revision", "")
                        stage = "capture"
                        record["stages"] = {}
                        if clarification_revision:
                            record["clarification"] = clarification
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
                                require_current(config, by_id[item["item_id"]], allowed_categories)
                                record["stages"]["capture"] = "done"
                                stage = "ocr"
                                cache_key = digest(
                                    [settings, item["fingerprint"], bundle(item)]
                                    + ([clarification_revision] if clarification_revision else [])
                                )
                                cache_file = directory / "cache" / (cache_key + ".json")
                                value = cache_read(cache_file, cache_key)
                                if not value:
                                    prior = retained.get(item["key"], {})
                                    checkpoint = prior.get("checkpoint", {})
                                    if (
                                        prior.get("fingerprint") == item["fingerprint"]
                                        and checkpoint.get("settings") == digest(settings)
                                        and checkpoint.get("clarification") == clarification_revision
                                        and prior.get("extraction_key")
                                    ):
                                        value = cache_read(
                                            directory / "cache" / (prior["extraction_key"] + ".json"),
                                            prior["extraction_key"],
                                        )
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
                                            require_current(
                                                config, by_id[item["item_id"]], allowed_categories
                                            )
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
                                    record_history(
                                        history_root,
                                        item,
                                        "ocr",
                                        "succeeded",
                                        message="Read text from the flyer capture.",
                                    )
                                    record["stages"]["ocr"] = "done"
                                    stage = "llm"
                                    model_text = text["text"]
                                    if clarification_revision:
                                        context = {
                                            "user_clarification": clarification.get("text", ""),
                                            "manual_product_corrections": clarification.get("manual", {}),
                                        }
                                        context["original_ocr"] = text["text"]
                                        model_text = json.dumps(context, ensure_ascii=False)
                                        if len(model_text) > 6000:
                                            context.pop("original_ocr")
                                            context["original_ocr_omitted"] = (
                                                "Original OCR exceeds the context budget; user input is unverified."
                                            )
                                            model_text = json.dumps(context, ensure_ascii=False)
                                    if not model_text.strip() or len(model_text) > 6000:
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
                                        require_current(config, by_id[item["item_id"]], allowed_categories)
                                        if server is None:
                                            try:
                                                server = stack.enter_context(
                                                    vision_server(runtime, **model_options)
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
                                        require_current(config, by_id[item["item_id"]], allowed_categories)
                                        result = text_extract(model_text, server)
                                        check_cancelled()
                                    if result["status"] != "extracted":
                                        record.update(
                                            status="failed",
                                            code="invalid_model_output",
                                            phase="ocr"
                                            if not text["text"].strip() or len(text["text"]) > 6000
                                            else "llm",
                                            reason="Offer text is empty or too long. Correct or clarify the offer text, then retry."
                                            if not model_text.strip() or len(model_text) > 6000
                                            else result.get("reason"),
                                            raw_result=result.get("raw", "")[:10000],
                                        )
                                        value = None
                                    else:
                                        fields = validate(result["fields"])
                                        record_history(
                                            history_root,
                                            item,
                                            "llm",
                                            "succeeded",
                                            message="The model returned structured offer details.",
                                        )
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
                                            atomic_json(
                                                cache_file,
                                                {"key": cache_key, "value": value, "sha256": digest(value)},
                                            )
                                if value:
                                    record["stages"].update(ocr="done", llm="done")
                                    stage = "reference"
                                    # Reconcile both fresh and older cached outputs against the
                                    # current verified capture, retaining the original model fields.
                                    model_fields = validate(value.get("model_fields", value["fields"]))
                                    fields, origins = reconcile_fields(
                                        model_fields, value["ocr"]["text"], item
                                    )
                                    source_fields = fields
                                    fields, clarified_updates, clarified_origins = (
                                        clarification_policy.resolve(model_fields, fields, clarification)
                                    )
                                    value = {
                                        **value,
                                        "model_fields": model_fields,
                                        "source_fields": source_fields,
                                        "fields": fields,
                                        "clarified_updates": clarified_updates,
                                        "field_origins": {**origins, **clarified_origins},
                                        "reconciliation_version": RECONCILIATION_VERSION,
                                        "issues": clarification_policy.remaining_issues(
                                            validate_evidence(fields, value["ocr"]["text"], item),
                                            clarified_updates,
                                        ),
                                    }
                                    evidence = verified_capture(item)
                                    value["detail_evidence"] = {
                                        "verified_title": evidence["title"] if evidence else None,
                                        "verified_description": (evidence.get("description") or "")[:600]
                                        if evidence
                                        else None,
                                        "verified_price": str(evidence.get("price") or "")[:32]
                                        if evidence
                                        else None,
                                        "ocr_excerpt": value["ocr"]["text"][:1200],
                                        "conditions_complete": bool(
                                            evidence and evidence.get("conditions_complete")
                                        ),
                                        "model_fields": model_fields,
                                    }
                                    reference_key = digest(
                                        [cache_key, value["fields"], catalog, REFERENCE_VERSION]
                                    )
                                    reference_file = directory / "references" / (reference_key + ".json")
                                    reference_saved = checkpoints.read(reference_file, reference_key)
                                    if reference_saved:
                                        value["reference_classification"] = reference_saved
                                    elif (
                                        value.get("reference_catalog") != catalog
                                        or value.get("reference_version") != REFERENCE_VERSION
                                    ):
                                        value.pop("reference_classification", None)
                                    requested_reference = clarification_policy.reference_query(
                                        clarification.get("text", "")
                                    )
                                    if requested_reference:
                                        # A requested mapping is resolved deterministically after this update.
                                        value["reference_classification"] = {
                                            "status": "review",
                                            "family": requested_reference,
                                        }
                                    if value.get("reference_classification", {}).get("status") in {
                                        None,
                                        "unavailable",
                                    }:
                                        emit("reference", f"Checking the reference product family: {label}.")
                                        try:
                                            candidates = shortlist(
                                                config,
                                                {
                                                    **item,
                                                    "category": fields["category"],
                                                    "reference_updates": clarified_updates,
                                                },
                                            )
                                            if candidates:
                                                record_history(history_root, item, "reference", "running")
                                                check_cancelled()
                                                require_current(
                                                    config, by_id[item["item_id"]], allowed_categories
                                                )
                                                if server is None:
                                                    try:
                                                        server = stack.enter_context(
                                                            vision_server(runtime, **model_options)
                                                        )
                                                    except Exception as error:
                                                        check_cancelled()
                                                        raise (
                                                            critical_error(error)
                                                            or FatalAnalysisError("runtime_start_failed")
                                                        ) from error
                                                require_current(
                                                    config, by_id[item["item_id"]], allowed_categories
                                                )
                                                value["reference_classification"] = classify_reference(
                                                    server,
                                                    *candidates,
                                                    **(
                                                        {"clarification": clarification}
                                                        if clarification_revision
                                                        else {}
                                                    ),
                                                )
                                                check_cancelled()
                                            else:
                                                value["reference_classification"] = {
                                                    "status": "no_candidates"
                                                }
                                        except OfferOutOfScope:
                                            raise
                                        except Exception as error:
                                            check_cancelled()
                                            fatal = critical_error(error)
                                            if fatal:
                                                raise fatal from error
                                            stack.close()
                                            server = None
                                            value["reference_classification"] = {"status": "unavailable"}
                                        classification = value["reference_classification"]["status"]
                                        record_history(
                                            history_root,
                                            item,
                                            "reference",
                                            "failed" if classification == "unavailable" else "succeeded",
                                            message={
                                                "confirmed": "The model family agrees with a compatible catalog series.",
                                                "review": "The model suggested a family. The catalog match needs review.",
                                                "abstained": "The model found no supported product family.",
                                                "no_candidates": "No eligible catalog family was available to classify.",
                                                "unavailable": "Reference classification could not finish.",
                                            }[classification],
                                        )
                                    classification = value["reference_classification"]["status"]
                                    value["reference_catalog"] = catalog
                                    value["reference_version"] = REFERENCE_VERSION
                                    record["stages"]["reference"] = (
                                        "failed" if classification == "unavailable" else "done"
                                    )
                                    if classification != "unavailable":
                                        checkpoints.write(
                                            reference_file, reference_key, value["reference_classification"]
                                        )
                                    atomic_json(
                                        cache_file,
                                        {"key": cache_key, "value": value, "sha256": digest(value)},
                                    )
                                    record.update(
                                        value, status="needs_review" if value["issues"] else "checks_passed"
                                    )
                                    record["extraction_key"] = cache_key
                                    record["extraction_sha256"] = read_json(cache_file)["sha256"]
                                    if classification == "unavailable":
                                        record.update(
                                            retryable=True,
                                            phase="reference",
                                            code="reference_unavailable",
                                            reason="Reference classification could not finish. Retry this step; extracted details are saved.",
                                        )
                            except OfferOutOfScope as error:
                                record.update(status="skipped", code=str(error), phase="selection")
                            except requests.Timeout:
                                check_cancelled()
                                # An abandoned HTTP request can still be generating or queued.
                                stack.close()
                                server = None
                                record.update(
                                    status="failed",
                                    code="inference_timeout",
                                    phase=stage,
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
                                    phase=stage,
                                    reason=stop_message(item_fatal.code)
                                    if item_fatal
                                    else "Offer extraction failed. Saved evidence is retained; Resume retries this offer.",
                                )
                        if record["status"] == "failed" and record.get("phase") == "capture":
                            record["reason"] = capture_message(record.get("code"))
                        if record["status"] in {"checks_passed", "needs_review"}:
                            reason = current_exclusion(config, by_id[item["item_id"]], allowed_categories)
                            if reason:
                                record.update(status="skipped", code=reason, phase="selection")
                        if record["status"] in {"checks_passed", "needs_review"}:
                            check_cancelled()
                            emit("validation", f"Checking extracted details against the flyer: {label}.")
                            stage = "validation"
                            try:
                                validation_key = digest(
                                    [
                                        record["fields"],
                                        VALIDATION_VERSION,
                                        clarification_policy.VERSION,
                                        record["ocr"],
                                        item["fingerprint"],
                                        bundle(item),
                                        RECONCILIATION_VERSION,
                                        item_id is not None,
                                        clarification_revision,
                                    ]
                                )
                                validation_file = directory / "validation" / (validation_key + ".json")
                                validated = checkpoints.read(validation_file, validation_key)
                                if validated:
                                    proposed, reasons, review = (
                                        validated["proposed"],
                                        validated["reasons"],
                                        validated["review"],
                                    )
                                else:
                                    proposed, reasons, review = application_candidates(
                                        item,
                                        record.get("source_fields", record["fields"]),
                                        record["ocr"]["text"],
                                        replace=item_id is not None and not recovery and not keep_manual,
                                    )
                                    proposed, reasons, review = clarification_policy.merge_candidates(
                                        proposed, reasons, review, record.get("clarified_updates", {})
                                    )
                                    checkpoints.write(
                                        validation_file,
                                        validation_key,
                                        {"proposed": proposed, "reasons": reasons, "review": review},
                                    )
                                record["stages"]["validation"] = "done"
                                if "price" in proposed:
                                    record["issues"] = validate_evidence(
                                        record["fields"],
                                        record["ocr"]["text"],
                                        {**item, "price": proposed["price"]},
                                    )
                                    record["issues"] = [
                                        issue
                                        for issue in record["issues"]
                                        if issue
                                        != "Extracted price does not unambiguously agree with the source price."
                                    ]
                                    record["issues"] = clarification_policy.remaining_issues(
                                        record["issues"], record.get("clarified_updates", {})
                                    )
                                    record["status"] = "needs_review" if record["issues"] else "checks_passed"
                                category_conflict = any(
                                    "category conflicts" in issue.lower() for issue in record["issues"]
                                )
                                identity_verified = verified_identity(
                                    item, record.get("source_fields", record["fields"]), record["ocr"]["text"]
                                )
                                family = (
                                    record.get("reference_classification", {}).get("family")
                                    if identity_verified
                                    and not category_conflict
                                    and not clarification_policy.reference_query(
                                        clarification.get("text", "")
                                    )
                                    else None
                                )

                                def select_reference(effective, original):
                                    if (
                                        corrections.get(identity(item), item["category"])
                                        == original["category"]
                                    ):
                                        return resolve_reference(config, family, effective, original)
                                    return None, None

                                require_current(config, by_id[item["item_id"]], allowed_categories)
                                stage = "application"
                                emit("application", f"Saving verified details: {label}.")
                                # Recovery keeps manual edits, including those supplied before retry.
                                record["application_key"] = digest(
                                    [
                                        snapshot,
                                        cache_key,
                                        validation_key,
                                        catalog,
                                        record.get("reference_classification"),
                                        "recovery" if recovery else "analysis",
                                    ]
                                )
                                applied = apply_analysis(
                                    config,
                                    item,
                                    record,
                                    proposed,
                                    reasons,
                                    resolve_reference=select_reference if family else None,
                                    replacement=None if recovery else replacement,
                                )
                                record["stages"]["application"] = "done"
                                record["application"] = {
                                    **applied,
                                    "review": [*review, *applied["review"]],
                                }
                                if clarification_revision:
                                    record["status"] = (
                                        "needs_review"
                                        if record["issues"] or record["application"]["review"]
                                        else "checks_passed"
                                    )
                            except OfferOutOfScope as error:
                                record.update(status="skipped", code=str(error), phase="selection")
                            except Exception as error:
                                check_cancelled()
                                item_fatal = critical_error(error)
                                record.update(
                                    status="failed",
                                    retryable=True,
                                    phase=stage,
                                    code=item_fatal.code
                                    if item_fatal
                                    else "application_failed"
                                    if stage == "application"
                                    else "validation_failed",
                                    reason="Verified details could not be saved. Saved extraction is kept; retry this step."
                                    if stage == "application"
                                    else "Evidence checks could not finish. Saved extraction is kept; retry this step.",
                                )
                                record["stages"][stage] = "failed"
                                print(
                                    json.dumps(
                                        {
                                            "stage": "application_error",
                                            "item_id": item_id,
                                            "error": str(error),
                                        }
                                    ),
                                    flush=True,
                                )
                                record["application"] = {
                                    "changes": [],
                                    "review": [
                                        "Could not apply corrections. Reload the offer before trying again."
                                    ],
                                }
                        if record.get("retryable"):
                            record["status"] = "failed"
                        if record["status"] == "failed":
                            record["stages"][record.get("phase", stage)] = "failed"
                        record["processed_at"] = now()
                        if item_id is not None:
                            record["analysis_snapshot"] = snapshot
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
                            else record.get("phase", "validation")
                            if outcome == "failed"
                            else "validation",
                            outcome,
                            result=record,
                            message="Offer is outside the active grocery analysis scope or is non-product content."
                            if outcome == "skipped"
                            else "Critical worker error; analysis must stop."
                            if item_fatal
                            else record["reason"]
                            + (" Continuing with the remaining offers." if item_id is None else "")
                            if outcome == "failed" and record.get("phase") == "capture"
                            else "Offer extraction failed; continuing with the remaining offers."
                            if outcome == "failed"
                            else "Check the flagged flyer details."
                            if record["issues"] or record.get("application", {}).get("review")
                            else "Flyer checks passed.",
                        )
                        record["category"] = analysis_category(config, item)
                        checkpoints.seal(record, settings, catalog, clarification_revision)
                        atomic_json(directory / "items" / (item["key"] + ".json"), record)
                        retain(record)
                        settled += 1
                        emit(
                            "capture" if record.get("phase") == "capture" else "validation",
                            f"{label}: {record['reason']}"
                            + (" Continuing with the remaining offers." if item_id is None else "")
                            if outcome == "failed" and record.get("phase") == "capture"
                            else f"{label}: {'skipped ineligible offer' if outcome == 'skipped' else 'critical worker error; stopping analysis' if item_fatal else 'extraction failed; continuing with remaining offers' if outcome == 'failed' else 'extracted, review needed' if record['issues'] else 'extracted, evidence checks passed'}.",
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
            if any(r["status"] == "failed" for r in report["items"]) or len(report["items"]) < report["total"]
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
            else "No eligible offers were found for this shopping week."
            if not inputs
            else "Item analysis couldn't extract details. Saved work is kept; Resume retries this offer."
            if item_id is not None and any(r["status"] == "failed" for r in report["items"])
            else "Item analysis finished. Review the suggested details below."
            if item_id is not None
            else f"Weekly analysis finished with {report['progress']['errors']} failed offers. Completed proposals are saved; Resume retries failed offers."
            if any(r["status"] == "failed" for r in report["items"])
            else "Weekly analysis finished. Verified details are saved; uncertain fields need review."
        )
        if recovery and report["status"] in {"done", "partial"}:
            target_result = next((record for record in report["items"] if record["item_id"] == target_id), {})
            message = (
                "This product still needs another attempt. Saved steps and the other products are kept."
                if target_result.get("status") == "failed"
                else "This product is no longer eligible. Other saved results are kept."
                if target_result.get("status") == "skipped"
                else "Product retry finished. Review the details; other saved results are kept."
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
