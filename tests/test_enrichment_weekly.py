from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import errno
import json
import sqlite3
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
import requests

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import read_json
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.extract import text_extract, validate_evidence
from grocery_pipeline.enrichment.runtime import cpu_command
from tests.test_enrichment_capture import fake_browser

pytest_plugins = ["tests.test_enrichment_capture"]


def config_for(source, tmp_path):
    return Config(
        source,
        tmp_path / "statscan.db",
        tmp_path / "benchmark.db",
        tmp_path / "raw",
        tmp_path / "state",
        tmp_path / "seeds",
        "unused",
    )


def fixed_dates(source):
    with sqlite3.connect(source) as db:
        db.execute("UPDATE flyers SET valid_from='2026-11-12 05:00:00',valid_to='2026-11-19 04:59:59'")
        db.execute("UPDATE items SET valid_from=NULL,valid_to=NULL")


def hybrid(monkeypatch):
    calls = []
    settings = {"version": "test", "ocr_assets": ["eng", "fra"], "tesseract": "fixture"}
    monkeypatch.setattr(weekly, "preflight", lambda _: settings)

    def ocr(files, runtime, timeout):
        assert files and all(file.exists() for file in files)
        calls.append("ocr")
        return {"text": "Apples 1 kg $2", "pages": ["Apples 1 kg $2"]}

    @contextmanager
    def server(runtime, *, text_only):
        assert text_only is True
        calls.append("server")
        try:
            yield (None, "fixture", {"cpu_verified": True, "text_only": True})
        finally:
            calls.append("closed")

    def model(text, server):
        assert text == "Apples 1 kg $2"
        assert "ocr" in calls
        calls.append("llm")
        return {
            "status": "extracted",
            "fields": {
                "product": "Apples 1 kg",
                "category": "produce",
                "quantity_text": "1 kg",
                "price_text": "$2",
                "conditions": [],
            },
        }

    monkeypatch.setattr(weekly, "ocr", ocr)
    monkeypatch.setattr(weekly, "vision_server", server)
    monkeypatch.setattr(weekly, "text_extract", model)
    return calls


def latest(config):
    root = config.state / "enrichment"
    snapshot = read_json(root / "latest.json")["snapshot"]
    report = read_json(root / snapshot / "report.json")
    report["items"] = [read_json(file) for file in (root / snapshot / "items").glob("*.json")]
    return report


def test_weekly_eastern_boundaries_effective_dates_and_open_ended(source):
    fixed_dates(source)
    before = datetime(2026, 11, 12, 4, 59, tzinfo=timezone.utc)
    after = datetime(2026, 11, 12, 5, tzinfo=timezone.utc)
    assert weekly.weekly_inventory(source, before) == ("2026-11-05", [])
    week, items = weekly.weekly_inventory(source, after)
    assert week == "2026-11-12" and len(items) == 9
    with sqlite3.connect(source) as db:
        # Item override excludes a flyer that otherwise overlaps; unknown dates match Browse.
        db.execute("UPDATE items SET valid_to='2026-11-12 04:59:59' WHERE id=11")
        db.execute("UPDATE items SET valid_from='2026-11-19 05:00:00' WHERE id=12")
        db.execute("UPDATE items SET valid_from='2026-11-18',valid_to='2026-11-13' WHERE id=13")
    assert len(weekly.weekly_inventory(source, after)[1]) == 6
    assert weekly.day("2026-11-12") == "2026-11-12"
    assert weekly.day("invalid") is None
    assert weekly.day("2026-02-30") is None


def test_all_weekly_offers_exceed_pilot_limits_and_resume_without_inference(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    hybrid_calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute(
            "INSERT INTO flyers SELECT 4,'4','https://flipp.com/en-ca/flyer/4',valid_from,valid_to,1 FROM flyers LIMIT 1"
        )
        for i in range(101, 213):
            db.execute(
                "INSERT INTO items SELECT ?,4,?,name,brand,price,?,content_hash,raw_json,valid_from,valid_to,category FROM items LIMIT 1",
                (i, str(i), f"https://flipp.com/en-ca/item/{i}"),
            )
    config = config_for(source, tmp_path)
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    events = []
    result = weekly.run_weekly(config, events.append)
    report = latest(config)
    assert result["enrichment_status"] == "done"
    assert report["total"] == 121 and report["flyers"] == 4
    assert len(report["items"]) == 121
    assert all(r["status"] == "checks_passed" for r in report["items"])
    assert all(r["review_required"] and not r["numeric_eligible"] for r in report["items"])
    assert not report["automatic_population_allowed"]
    assert report["independent_category_accuracy"] is None
    assert {e["stage"] for e in events} >= {"inventory", "capture", "ocr", "llm", "validation", "done"}
    assert hybrid_calls.count("llm") == hybrid_calls.count("ocr") == 121
    assert hybrid_calls.count("server") == hybrid_calls.count("closed")
    hybrid_calls.clear()
    result = weekly.run_weekly(config)
    assert result["progress"]["cache_hits"] == 121
    assert hybrid_calls == []
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    assert not config.benchmark.exists() and not config.statscan.exists()


def test_analysis_continues_past_old_session_limit_without_pausing(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    clock = [0]
    monkeypatch.setenv("ENRICHMENT_SESSION_SECONDS", "1")
    monkeypatch.setattr(weekly, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    original = weekly.text_extract

    def model(*args):
        clock[0] += 3600
        return original(*args)

    monkeypatch.setattr(weekly, "text_extract", model)
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    assert result["enrichment_status"] == "done"
    assert result["progress"]["completed"] == 9
    assert result["progress"]["elapsed_seconds"] == 9 * 3600
    assert calls.count("llm") == 9


@pytest.mark.parametrize(
    "phase,error",
    [
        ("ocr", RuntimeError("private/path/unreadable OCR")),
        ("ocr", subprocess.TimeoutExpired("tesseract", 30)),
        ("text_extract", RuntimeError("private/path/model parsing failed")),
        ("text_extract", ValueError("private/path/invalid fields")),
        ("text_extract", requests.ConnectionError("private/path/connection dropped")),
    ],
)
def test_repeated_offer_errors_continue_through_all_flyers(source, tmp_path, monkeypatch, phase, error):
    fake_browser(monkeypatch)
    hybrid(monkeypatch)

    def fail(*_args):
        raise error

    monkeypatch.setattr(weekly, phase, fail)
    config = config_for(source, tmp_path)
    events = []
    result = weekly.run_weekly(config, events.append)
    assert result["enrichment_status"] == "partial"
    assert result["progress"]["errors"] == result["progress"]["completed"] == 9
    assert len(latest(config)["items"]) == 9
    assert "9 failed offers" in result["message"]
    failures = [e["message"] for e in events if "extraction failed" in e["message"]]
    assert len(failures) == 9 and all("continuing" in m for m in failures)
    assert not any("stopping" in e["message"] or "private/path" in e["message"] for e in events)


def test_slow_cpu_requests_recycle_server_continue_and_resume_failed_offers(source, tmp_path, monkeypatch):
    import requests

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    model = weekly.text_extract
    attempts = []

    def slow(text, server):
        attempts.append(1)
        if len(attempts) <= 3:
            raise requests.ReadTimeout("private address")
        return model(text, server)

    monkeypatch.setattr(weekly, "text_extract", slow)
    config = config_for(source, tmp_path)
    events = []
    first = weekly.run_weekly(config, events.append)
    report = latest(config)
    assert first["enrichment_status"] == "partial" and first["progress"]["completed"] == 9
    assert {r["code"] for r in report["items"] if r["status"] == "failed"} == {"inference_timeout"}
    assert calls.count("server") == calls.count("closed") == 5
    assert sum(e["stage"] == "llm_timeout" for e in events) == 3
    assert not any("private address" in e["message"] for e in events)
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["enrichment_status"] == "done"
    assert resumed["progress"]["cache_hits"] == 6 and len(attempts) == 12
    assert calls.count("ocr") == 9


def test_critical_model_start_failure_retains_prior_success_and_resumes(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    healthy = weekly.vision_server
    starts = []

    @contextmanager
    def unavailable(runtime, *, text_only):
        starts.append(1)
        if len(starts) == 2:
            raise RuntimeError("private/path/CPU safety or startup failed")
        with healthy(runtime, text_only=text_only) as server:
            yield server

    monkeypatch.setattr(weekly, "vision_server", unavailable)
    config = config_for(source, tmp_path)
    events = []
    result = weekly.run_weekly(config, events.append)
    assert result["enrichment_status"] == "failed" and result["code"] == "runtime_start_failed"
    assert result["progress"]["completed"] == 4 and result["progress"]["errors"] == 1
    assert calls.count("llm") == 3
    assert "could not start safely" in result["message"] and "private/path" not in result["message"]
    assert any("critical worker error; stopping" in e["message"] for e in events)
    assert sum(r["status"] == "checks_passed" for r in latest(config)["items"]) == 3
    monkeypatch.setattr(weekly, "vision_server", healthy)
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["enrichment_status"] == "done" and resumed["progress"]["cache_hits"] == 3
    assert calls.count("llm") == 9 and calls.count("ocr") == 9


def test_ordinary_failure_streak_keeps_later_successes_and_resume_retries_only_failures(
    source, tmp_path, monkeypatch
):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    model = weekly.text_extract
    attempts = []

    def extract(text, server):
        attempts.append(1)
        if len(attempts) <= 4:
            raise ValueError("private invalid offer output")
        return model(text, server)

    monkeypatch.setattr(weekly, "text_extract", extract)
    config = config_for(source, tmp_path)
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    first = weekly.run_weekly(config)
    assert first["enrichment_status"] == "partial" and first["progress"]["completed"] == 9
    assert first["progress"]["errors"] == 4 and first["progress"]["checked"] == 5
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["enrichment_status"] == "done" and resumed["progress"]["cache_hits"] == 5
    assert len(attempts) == 13 and calls.count("ocr") == calls.count("llm") == 9
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before


@pytest.mark.parametrize(
    "error,code",
    [
        (MemoryError("private memory details"), "analysis_resources_exhausted"),
        (OSError(errno.ENOSPC, "private disk details"), "analysis_storage_failed"),
        (PermissionError("private access details"), "analysis_access_denied"),
        (FileNotFoundError("private binary details"), "tesseract_missing"),
    ],
)
def test_critical_resources_or_missing_ocr_stop_immediately(source, tmp_path, monkeypatch, error, code):
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    attempts = []

    def fail(*args):
        attempts.append(1)
        raise error

    monkeypatch.setattr(weekly, "ocr", fail)
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    assert result["enrichment_status"] == "failed" and result["code"] == code
    assert len(attempts) == result["progress"]["completed"] == 1
    assert latest(config)["items"][0]["code"] == code
    assert "private" not in result["message"]


def test_capture_worker_infrastructure_failure_stops_without_ocr(source, tmp_path, monkeypatch):
    calls = hybrid(monkeypatch)
    monkeypatch.setattr(
        weekly,
        "capture",
        lambda *a, **k: {
            "status": "failed",
            "error": "private/path/Chromium could not launch",
            "items": [],
        },
    )
    result = weekly.run_weekly(config_for(source, tmp_path))
    assert result["enrichment_status"] == "failed" and result["code"] == "capture_runtime_failed"
    assert result["progress"]["completed"] == 0 and calls == []
    assert "private" not in result["message"]


@pytest.mark.parametrize("error", [FileNotFoundError("private image"), PermissionError("private image")])
def test_unreadable_individual_images_do_not_stop_other_offers(source, tmp_path, monkeypatch, error):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    verify = weekly.image_valid
    checked = []

    def unreadable(directory, item):
        checked.append(item["item_id"])
        if len(checked) <= 4:
            raise error
        return verify(directory, item)

    monkeypatch.setattr(weekly, "image_valid", unreadable)
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    assert result["enrichment_status"] == "partial" and result["progress"]["completed"] == 9
    assert result["progress"]["errors"] == 4 and calls.count("llm") == 5
    assert {r["code"] for r in latest(config)["items"] if r["status"] == "failed"} == {
        "invalid_capture_evidence"
    }


def test_result_storage_failure_stops_before_next_offer(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    save = weekly.atomic_json

    def no_space(file, value):
        if file.parent.name == "items":
            raise OSError(errno.ENOSPC, "private storage details")
        return save(file, value)

    monkeypatch.setattr(weekly, "atomic_json", no_space)
    result = weekly.run_weekly(config_for(source, tmp_path))
    assert result["enrichment_status"] == "failed" and result["code"] == "analysis_storage_failed"
    assert calls.count("llm") == 1
    assert "private" not in result["message"]


def test_evidence_validation_rejects_hallucination_and_omitted_conditions():
    fields = {
        "product": "Apples 1 kg",
        "category": "produce",
        "quantity_text": "1 kg",
        "price_text": "$2",
        "conditions": [],
    }
    item = {"name": "Apples 1 kg", "price": 2, "evidence": {"text": "Member Price Limit 4"}}
    issues = validate_evidence(fields, "Apples 1 kg $2 Member Price Limit 4", item)
    assert any("membership" in issue for issue in issues)
    assert any("limit" in issue for issue in issues)
    fields.update(
        quantity_text="2", price_text="$9", product="Lemons", category="uncategorized", conditions=["Buy 6"]
    )
    issues = validate_evidence(fields, "Apples 1 kg $2", item)
    assert any("not copied" in issue for issue in issues)
    assert any("explicit unit" in issue for issue in issues)
    assert any("source price" in issue for issue in issues)
    assert any("Category" in issue for issue in issues)


def test_known_category_conflict_and_dates_are_flagged_without_overwriting():
    fields = {
        "product": "Great Value frozen meat lasagna",
        "category": "produce",
        "quantity_text": "1 kg",
        "price_text": "$2",
        "conditions": ["Valid Nov 12, 2026"],
    }
    item = {"name": fields["product"], "price": 2}
    issues = validate_evidence(fields, "Great Value frozen meat lasagna 1 kg $2 Valid Nov 12, 2026", item)
    assert any("category conflicts" in issue for issue in issues)
    assert any("validity dates" in issue for issue in issues)
    assert fields["category"] == "produce"


def test_text_transport_sends_only_ocr_and_rejects_oversized_context(monkeypatch):
    from grocery_pipeline.enrichment import extract

    seen = []

    def transport(files, server, timeout, **kwargs):
        seen.append((files, kwargs))
        return {"status": "extracted"}

    monkeypatch.setattr(extract, "vision", transport)
    assert text_extract("Apples 1 kg $2", None)["status"] == "extracted"
    assert seen == [([], {"ocr_text": "Apples 1 kg $2"})]
    assert text_extract("", None)["status"] == "invalid_output"
    assert text_extract("x" * 6001, None)["status"] == "invalid_output"
    cmd = cpu_command(Path("/fixture"), 123, "secret", text_only=True)
    assert "--no-mmproj" in cmd and "--mmproj" not in cmd
    assert cmd[cmd.index("--gpu-layers") + 1] == "0"


def test_corrupted_cached_proposal_is_not_reused(tmp_path):
    file = tmp_path / "cached.json"
    file.write_text(json.dumps({"key": "k", "value": {"fields": {}}, "sha256": "wrong"}))
    assert weekly.cache_read(file, "k") is None
    file.write_text("invalid-json")
    assert weekly.cache_read(file, "k") is None


def test_missing_runtime_fails_before_work(tmp_path, monkeypatch):
    monkeypatch.setattr(weekly.shutil, "which", lambda _: None)
    with pytest.raises(ValueError, match="Tesseract"):
        weekly.preflight(tmp_path)


def test_enrichment_job_singleflight_and_public_progress(source, tmp_path, monkeypatch):
    import os
    import signal
    from grocery_pipeline import jobs

    config = config_for(source, tmp_path)
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *args, **kwargs: SimpleNamespace(pid=os.getpid()))
    monkeypatch.setattr(signal, "signal", lambda *args: None)
    first = jobs.enqueue(config, "enrichment")
    assert jobs.enqueue(config, "enrichment")["id"] == first["id"]

    def run(config, progress, **kwargs):
        progress(
            {
                "stage": "ocr",
                "message": "Reading item 11",
                "week": "2026-11-12",
                "total": 121,
                "completed": 10,
                "checked": 8,
                "flagged": 1,
                "errors": 1,
                "cache_hits": 0,
                "elapsed_seconds": 20,
                "remaining_seconds": 222,
            }
        )
        return {"message": "Saved proposals", "enrichment_status": "paused"}

    monkeypatch.setattr(weekly, "run_weekly", run)
    job = jobs.worker(config, first["id"])
    assert job["status"] == "done" and job["analysis"]["total"] == 121
    assert job["events"][-1]["stage"] == "ocr"
    assert read_json(config.state / "jobs" / (job["id"] + ".json"))["result"]["enrichment_status"] == "paused"


@pytest.mark.parametrize("phase", ["ocr", "llm"])
def test_cancellation_keeps_completed_results_records_outcome_and_can_resume(
    source, tmp_path, monkeypatch, phase
):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    cancelled = [False]
    original = getattr(weekly, "ocr" if phase == "ocr" else "text_extract")
    count = [0]

    def interrupted(*args):
        count[0] += 1
        if count[0] == 2:
            cancelled[0] = True
            raise ConnectionError("owned operation stopped")
        return original(*args)

    monkeypatch.setattr(weekly, "ocr" if phase == "ocr" else "text_extract", interrupted)
    first = weekly.run_weekly(config, cancelled=lambda: cancelled[0])
    assert first["enrichment_status"] == "cancelled"
    assert first["progress"]["completed"] == 1 and first["progress"]["errors"] == 0
    histories = [read_json(p) for p in (config.state / "enrichment" / "item-history").glob("*.json")]
    assert any(h["outcome"] == "cancelled" and h["events"][-1]["stage"] == "cancelled" for h in histories)
    assert any(h.get("result", {}).get("status") == "checks_passed" for h in histories)
    cancelled[0] = False
    monkeypatch.setattr(weekly, "ocr" if phase == "ocr" else "text_extract", original)
    resumed = weekly.run_weekly(config)
    assert resumed["enrichment_status"] == "done" and resumed["progress"]["completed"] == 9
    assert resumed["progress"]["cache_hits"] == 1
    assert calls.count("llm") == 9


def test_compact_activity_has_no_repeated_snapshot_counters_or_capture_keys(
    source, tmp_path, monkeypatch, capsys
):
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    directory = config.state / "enrichment" / result["snapshot"]
    events = [json.loads(line) for line in (directory / "events.jsonl").read_text().splitlines()]
    assert all(set(event) <= {"at", "stage", "message", "item_id"} for event in events)
    assert any("Apples 1 kg" in event["message"] and "Fixture Store" in event["message"] for event in events)
    assert '"key"' not in capsys.readouterr().out
    assert all(not (p / "events.jsonl").exists() for p in (directory / "captures").iterdir())
    before = {p.name: p.read_bytes() for p in (config.state / "enrichment" / "item-history").glob("*.json")}
    weekly.run_weekly(config)
    assert {
        p.name: p.read_bytes() for p in (config.state / "enrichment" / "item-history").glob("*.json")
    } == before


def test_cancelling_during_capture_records_cancelled_offer_and_skips_inference(source, tmp_path, monkeypatch):
    from grocery_pipeline.enrichment import capture as pilot

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    original = pilot.subprocess.Popen
    cancelled = [False]

    class Browser(original):
        def write(self, raw):
            super().write(raw)
            item = json.loads(raw)["items"][0]
            self.stdout.insert(
                0, json.dumps({"kind": "progress", "stage": "opening", "item_id": item["item_id"]})
            )

    monkeypatch.setattr(pilot.subprocess, "Popen", Browser)

    def progress(event):
        if event["stage"] == "capture" and event.get("current_item"):
            cancelled[0] = True

    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config, progress, cancelled=lambda: cancelled[0])
    assert result["enrichment_status"] == "cancelled"
    assert result["progress"]["completed"] == result["progress"]["errors"] == 0
    assert calls == []
    history = [read_json(p) for p in (config.state / "enrichment" / "item-history").glob("*.json")]
    assert len(history) == 1 and history[0]["outcome"] == "cancelled"
    cancelled[0] = False
    assert weekly.run_weekly(config)["progress"]["completed"] == 9


def test_source_changed_audit_is_archived_and_new_result_does_not_inherit_success(source, tmp_path):
    from grocery_pipeline.enrichment.history import record

    item = weekly.weekly_inventory(source)[1][0]
    root = tmp_path / "audit"
    record(
        root,
        item,
        "validation",
        "succeeded",
        result={
            "status": "checks_passed",
            "extracted_at": "2026-11-17T12:00:00Z",
            "fields": {"product": "Apples"},
            "issues": [],
        },
    )
    record(root, {**item, "content_hash": "new-source"}, "capture", "running")
    current = read_json(next((root / "item-history").glob("*.json")))
    archived = read_json(next((root / "item-history" / "archive").glob("*.json")))
    assert current["outcome"] == "running" and "result" not in current
    assert archived["outcome"] == "succeeded"
    assert archived["result"]["extracted_at"] == "2026-11-17T12:00:00Z"


def test_product_selection_skips_promotions_but_keeps_unpriced_products(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute(
            "UPDATE items SET name='Téléchargez notre application',raw_json=? WHERE id=11",
            (json.dumps({"display_type": 5}),),
        )
        db.execute(
            "UPDATE items SET name='22',price=22,raw_json=? WHERE id=12", (json.dumps({"display_type": 7}),)
        )
        db.execute("UPDATE items SET item_url='https://flipp.com/en-ca/flyer/1' WHERE id=13")
        db.execute("UPDATE items SET price=NULL WHERE id=21")
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    report = latest(config)
    assert report["inventory_count"] == 9 and report["skipped_count"] == 3
    assert report["total"] == len(report["items"]) == calls.count("llm") == 6
    assert {item["item_id"] for item in report["items"]} == {21, 22, 23, 31, 32, 33}
    assert {item["reason"] for item in report["skipped"]} == {"promotion_or_page_label", "invalid_item_url"}
    histories = [read_json(p) for p in (config.state / "enrichment" / "item-history").glob("*.json")]
    assert sum(h["outcome"] == "skipped" for h in histories) == 3
    assert result["progress"]["skipped_count"] == 3


def test_only_produce_reaches_capture_ocr_or_inference(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        for item_id, category in zip(
            [11, 12, 13, 21, 22, 23, 31, 32],
            ["dairy_eggs", "meat", "bakery", "seafood", "pantry", "uncategorized", "household", None],
        ):
            db.execute("UPDATE items SET category=?,item_url='unsupported' WHERE id=?", (category, item_id))
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    config = config_for(source, tmp_path)
    events, captured = [], []
    capture = weekly.capture

    def capture_produce(*args, **kwargs):
        captured.extend(item["item_id"] for item in kwargs["selected"])
        return capture(*args, **kwargs)

    monkeypatch.setattr(weekly, "capture", capture_produce)
    result = weekly.run_weekly(config, events.append)
    report = latest(config)
    assert result["enrichment_status"] == "done"
    assert report["inventory_count"] == 9 and report["total"] == 1
    assert captured == [33] and calls.count("ocr") == calls.count("llm") == 1
    assert report["excluded_non_produce_count"] == report["skipped_count"] == 8
    assert report["skipped"] == []  # Non-produce exclusions stay compact and have no OCR audit.
    assert len(list((config.state / "enrichment" / "item-history").glob("*.json"))) == 1
    assert report["settings"]["categories"] == ["produce"]
    assert "Selected 1 produce offers" in events[0]["message"]
    assert "excluded 8 non-produce/unclassified" in events[0]["message"]
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before


def test_produce_scope_honors_manual_categories_and_resume_rechecks_them(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET category='dairy_eggs' WHERE id=11")
    items = {it["item_id"]: it for it in weekly.weekly_inventory(source)[1]}
    entries = [
        {"key": weekly.identity(items[item_id]), "category": category, "updated_at": "2026-11-17T12:00:00Z"}
        for item_id, category in [(11, "produce"), (12, "dairy_eggs")]
    ]
    seed = tmp_path / "item-categories.json"
    seed.write_text(json.dumps({"version": 1, "entries": entries}))
    config = config_for(source, tmp_path)
    first = weekly.run_weekly(config)
    report = latest(config)
    assert report["total"] == 8 and report["excluded_non_produce_count"] == 1
    assert 11 in {item["item_id"] for item in report["items"]}
    assert 12 not in {item["item_id"] for item in report["items"]}
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["progress"]["cache_hits"] == 8 and calls.count("llm") == 8
    entries[0]["category"] = "meat"
    seed.write_text(json.dumps({"version": 1, "entries": entries}))
    changed = weekly.run_weekly(config, action="resume")
    assert changed["code"] == "resume_source_changed" and "Restart" in changed["message"]
    assert calls.count("llm") == 8
    assert read_json(config.state / "enrichment" / "latest.json")["snapshot"] == first["snapshot"]


def test_no_produce_completes_without_starting_capture_ocr_or_model(source, tmp_path, monkeypatch):
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET category='uncategorized'")
    monkeypatch.setattr(weekly, "capture", lambda *a, **k: pytest.fail("Non-produce capture started"))
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config)
    report = latest(config)
    assert result["enrichment_status"] == "done" and report["total"] == 0
    assert report["excluded_non_produce_count"] == report["skipped_count"] == 9
    assert report["items"] == report["skipped"] == calls == []
    assert not (config.state / "enrichment" / "item-history").exists()


def test_resume_cannot_reuse_a_legacy_all_category_scope(source, tmp_path, monkeypatch):
    from grocery_pipeline.common.db import atomic_json, digest

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    first = weekly.run_weekly(config)
    directory = config.state / "enrichment" / first["snapshot"]
    report = read_json(directory / "report.json")
    legacy_settings = {k: v for k, v in report["settings"].items() if k != "categories"}
    report["basis"] = digest(
        [
            str(source.resolve()),
            report["week"],
            legacy_settings,
            weekly.POLICY_VERSION,
            [item["fingerprint"] for item in weekly.weekly_inventory(source)[1]],
        ]
    )
    atomic_json(directory / "report.json", report)
    before = (directory / "report.json").read_bytes()
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["code"] == "resume_source_changed" and "produce-only" in resumed["message"]
    assert (directory / "report.json").read_bytes() == before
    assert calls.count("llm") == 9


def test_invalid_manual_category_seed_fails_closed_before_extraction(source, tmp_path, monkeypatch):
    calls = hybrid(monkeypatch)
    (tmp_path / "item-categories.json").write_text('{"version":1,"entries":[{"key":"bad","category":[]}]}')
    monkeypatch.setattr(
        weekly, "capture", lambda *a, **k: pytest.fail("Capture started with invalid categories")
    )
    with pytest.raises(ValueError, match="category correction"):
        weekly.run_weekly(config_for(source, tmp_path))
    assert calls == []


def test_restart_is_fresh_resume_reuses_and_preserves_previous_results(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    first = weekly.run_weekly(config, action="start")
    old_directory = config.state / "enrichment" / first["snapshot"]
    old_report = (old_directory / "report.json").read_bytes()
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["snapshot"] == first["snapshot"] and resumed["progress"]["cache_hits"] == 9
    assert calls.count("llm") == 9
    saved = (old_directory / "report.json").read_bytes()
    restarted = weekly.run_weekly(config, action="restart")
    assert restarted["snapshot"] != first["snapshot"]
    assert restarted["progress"]["cache_hits"] == 0 and calls.count("llm") == 18
    assert (old_directory / "report.json").read_bytes() == saved
    assert old_report
    assert len(list((old_directory / "items").glob("*.json"))) == 9


def test_resume_rejects_changed_source_without_silently_starting_new_scope(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    first = weekly.run_weekly(config, action="start")
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET content_hash='new-source' WHERE id=11")
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["enrichment_status"] == "failed" and resumed["code"] == "resume_source_changed"
    assert read_json(config.state / "enrichment" / "latest.json")["snapshot"] == first["snapshot"]
    assert calls.count("llm") == 9


def test_live_nonproduct_detection_is_skipped_before_ocr_and_not_counted_as_checked(
    source, tmp_path, monkeypatch
):
    from grocery_pipeline.enrichment import capture as pilot

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    original = pilot.subprocess.Popen

    class Browser(original):
        def write(self, raw):
            super().write(raw)
            rewritten = []
            for line in self.stdout:
                result = json.loads(line)
                if result.get("item_id") == 11:
                    result.update(status="failed", code="non_product_offer")
                rewritten.append(json.dumps(result))
            self.stdout = rewritten

    monkeypatch.setattr(pilot.subprocess, "Popen", Browser)
    result = weekly.run_weekly(config_for(source, tmp_path))
    assert result["enrichment_status"] == "done"
    assert result["progress"]["skipped_count"] == 1
    assert result["progress"]["checked"] == 8
    assert result["progress"]["errors"] == 0 and calls.count("llm") == 8
