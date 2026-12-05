import hashlib
import os
from types import SimpleNamespace

import pytest

from grocery_pipeline.common.db import atomic_json, read_json, lock, readonly
from grocery_pipeline.prices import KEY_SQL as PRICE_KEY_SQL
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.activity import clear_activity
from grocery_pipeline.enrichment.history import identity, record
from grocery_pipeline import jobs
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import config_for, hybrid, latest

pytest_plugins = ["tests.test_enrichment_capture"]


def item_report(config, item_id):
    root = config.state / "enrichment" / "item-runs" / str(item_id)
    pointer = read_json(root / "latest.json")
    report = read_json(root / pointer["snapshot"] / "report.json")
    report["items"] = [read_json(p) for p in (root / pointer["snapshot"] / "items").glob("*.json")]
    return report


def test_item_analysis_isolated_from_weekly_scope_and_audits_are_shared(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    weekly.run_weekly(config)
    root = config.state / "enrichment"
    pointer = (root / "latest.json").read_bytes()
    old = latest(config)
    old_report = (root / old["snapshot"] / "report.json").read_bytes()
    item = weekly.source_inventory(source, [11])[0]
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    selected = []
    capture = weekly.capture

    def one(*args, **kwargs):
        selected.extend((i["item_id"], i["item_url"]) for i in kwargs["selected"])
        return capture(*args, **kwargs)

    monkeypatch.setattr(weekly, "capture", one)
    result = weekly.run_weekly(config, action="restart", item_id=11, item_key=identity(item))
    assert result["enrichment_status"] == "done" and result["progress"]["total"] == 1
    assert calls.count("llm") == 10 and selected == [(11, item["item_url"])]
    report = item_report(config, 11)
    assert report["item_id"] == 11 and len(report["items"]) == 1
    assert (root / "latest.json").read_bytes() == pointer
    assert (root / old["snapshot"] / "report.json").read_bytes() == old_report
    audit = root / "item-history" / (hashlib.sha256(identity(item).encode()).hexdigest() + ".json")
    entry = read_json(audit)
    checked = entry["result"]
    assert checked["fields"]["product"] == "Apples 1 kg"
    assert checked["analysis_snapshot"] == report["snapshot"] == result["snapshot"]
    assert checked["reference_classification"] == {"status": "no_candidates"}
    assert [event["stage"] for event in entry["events"][-3:]] == ["llm", "reference", "validation"]
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before


def test_item_analysis_rejects_expired_offer_and_changed_identity(source, tmp_path, monkeypatch):
    import sqlite3

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET valid_to='2000-01-01' WHERE id=11")
    item = weekly.source_inventory(source, [11])[0]
    assert 11 not in {i["item_id"] for i in weekly.weekly_inventory(source)[1]}
    config = config_for(source, tmp_path)
    result = weekly.run_weekly(config, item_id=11, item_key=identity(item))
    assert result["code"] == "inactive_flyer" and not calls
    stale = weekly.run_weekly(config, item_id=11, item_key="stale")
    assert stale["code"] == "resume_item_changed" and not calls
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET content_hash='changed' WHERE id=11")
    changed = weekly.run_weekly(config, action="resume", item_id=11, item_key=identity(item))
    assert changed["code"] == "inactive_flyer" and not calls


def test_item_scope_rejects_unsupported_category(source, tmp_path, monkeypatch):
    import sqlite3

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET category='household' WHERE id=11")
    item = weekly.source_inventory(source, [11])[0]
    result = weekly.run_weekly(config_for(source, tmp_path), item_id=11, item_key=identity(item))
    assert result["code"] == "unsupported_category" and not calls
    assert result["enrichment_status"] == "failed"


def test_shared_job_lock_rejects_cross_scope_attachment(source, tmp_path, monkeypatch):
    config = config_for(source, tmp_path)
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *a, **k: SimpleNamespace(pid=os.getpid()))
    key = identity(weekly.source_inventory(source, [11])[0])
    first = jobs.enqueue(config, "enrichment", analysis_action="restart", item_id=11, item_key=key)
    assert first["analysis_item_id"] == 11
    assert (
        jobs.enqueue(config, "enrichment", analysis_action="resume", item_id=11, item_key=key)["id"]
        == first["id"]
    )
    for scope in [{}, {"item_id": 12, "item_key": key}]:
        with pytest.raises(ValueError, match="Another analysis"):
            jobs.enqueue(config, "enrichment", **scope)


def test_clear_activity_retains_values_results_and_other_item_history(source, tmp_path, monkeypatch):
    import sqlite3

    # Capture fixtures omit price calculation columns; activity uses the full price identity.
    with sqlite3.connect(source) as db:
        for column in [
            "calc_unit",
            "calc_unit_price",
            "calc_basis",
            "pre_price_text",
            "post_price_text",
            "description",
            "sale_story",
        ]:
            db.execute(f"ALTER TABLE items ADD COLUMN {column}")
    config = config_for(source, tmp_path)
    item, other = weekly.source_inventory(source, [11, 12])
    root = config.state / "enrichment"
    fields = {"product": "Apples", "category": "produce"}
    record(
        root,
        item,
        "validation",
        "succeeded",
        result={
            "status": "checks_passed",
            "fields": fields,
            "issues": [],
            "extracted_at": "2026-01-01T00:00:00Z",
        },
    )
    record(root, other, "ocr", "failed")
    key = identity(item)
    file = root / "item-history" / (hashlib.sha256(key.encode()).hexdigest() + ".json")
    other_file = root / "item-history" / (hashlib.sha256(identity(other).encode()).hexdigest() + ".json")
    original = read_json(file)
    other_bytes = other_file.read_bytes()
    source_bytes = source.read_bytes()
    seeds = []
    with readonly(source) as db:
        price_key = db.execute(
            f"SELECT {PRICE_KEY_SQL} AS key FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id WHERE i.id=11"
        ).fetchone()["key"]
    for field, value in [("price", 7), ("category", "bakery")]:
        path = tmp_path / (field + ".json")
        monkeypatch.setenv("FLYER_" + field.upper() + "_OVERRIDES", str(path))
        atomic_json(
            path,
            {
                "version": 1,
                "entries": [
                    {"key": price_key if field == "price" else key, field: value, "updated_at": "2099-01-01"}
                ],
                "history": [
                    {"key": price_key if field == "price" else key, field: value, "at": "2099-01-01"}
                ],
            },
        )
        seeds.append((path, path.read_bytes()))
    assert clear_activity(config, 11, key) == {"cleared": True}
    cleared = read_json(file)
    assert cleared["events"] == [] and cleared["result"] == original["result"]
    assert cleared["updated_at"] == original["updated_at"]
    assert set(cleared["hidden_manual_activity"]) == {"price", "category"}
    assert all(
        len(values) == 1 and len(values[0]) == 64 for values in cleared["hidden_manual_activity"].values()
    )
    assert other_file.read_bytes() == other_bytes and source.read_bytes() == source_bytes
    assert all(p.read_bytes() == data for p, data in seeds)
    record(root, item, "ocr", "running")
    assert len(read_json(file)["events"]) == 1
    record(root, {**item, "content_hash": "new"}, "ocr", "running")
    assert read_json(file)["hidden_manual_activity"] == cleared["hidden_manual_activity"]
    before = file.read_bytes()
    assert clear_activity(config, 11, "stale")["status"] == 409
    assert file.read_bytes() == before
    with lock(file.with_suffix(".lock")):
        with pytest.raises(BlockingIOError):
            clear_activity(config, 11, key)


def test_item_cancel_resumes_only_selected_offer_and_reuses_capture(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    item = weekly.source_inventory(source, [11])[0]
    original = weekly.text_extract
    stopped = [False]

    def interrupted(*args):
        stopped[0] = True
        raise ConnectionError("cancel owned inference")

    monkeypatch.setattr(weekly, "text_extract", interrupted)
    result = weekly.run_weekly(config, item_id=11, item_key=identity(item), cancelled=lambda: stopped[0])
    assert result["enrichment_status"] == "cancelled"
    assert result["progress"]["errors"] == 0
    assert calls.count("ocr") == 1
    monkeypatch.setattr(weekly, "text_extract", original)
    resumed = weekly.run_weekly(config, action="resume", item_id=11, item_key=identity(item))
    assert resumed["enrichment_status"] == "done" and resumed["progress"]["total"] == 1
    assert calls.count("ocr") == 1 and calls.count("llm") == 1
    assert not (config.state / "enrichment" / "latest.json").exists()


def test_background_worker_forwards_persisted_item_scope(source, tmp_path, monkeypatch):
    import uuid

    config = config_for(source, tmp_path)
    identifier = str(uuid.uuid4())
    key = identity(weekly.source_inventory(source, [11])[0])
    atomic_json(
        config.state / "jobs" / (identifier + ".json"),
        {
            "id": identifier,
            "dataset": "enrichment",
            "status": "queued",
            "analysis_action": "resume",
            "analysis_item_id": 11,
            "analysis_item_key": key,
        },
    )
    captured = []

    def execute(_config, dataset, force, **kwargs):
        captured.append((dataset, kwargs["analysis_action"], kwargs["item_id"], kwargs["item_key"]))
        return {"enrichment_status": "done", "message": "Finished selected offer."}

    monkeypatch.setattr(jobs, "execute", execute)
    assert jobs.worker(config, identifier)["status"] == "done"
    assert captured == [("enrichment", "resume", 11, key)]


@pytest.mark.parametrize("single", [False, True])
def test_capture_failure_has_specific_reason_correct_stage_and_never_runs_ocr(
    source, tmp_path, monkeypatch, single
):
    from grocery_pipeline.enrichment.errors import capture_message

    config = config_for(source, tmp_path)
    calls = hybrid(monkeypatch)
    item = weekly.source_inventory(source, [11])[0]

    def obstructed(*args, **kwargs):
        return {
            "status": "partial",
            "items": [
                {
                    **selected,
                    "status": "failed",
                    "code": "obscured_or_clipped",
                    "message": "private DOM information",
                }
                for selected in kwargs["selected"]
            ],
        }

    monkeypatch.setattr(weekly, "capture", obstructed)
    events = []
    result = weekly.run_weekly(
        config, events.append, **({"item_id": 11, "item_key": identity(item)} if single else {})
    )
    assert result["enrichment_status"] == "partial" and calls == []
    assert result["progress"]["completed"] == (1 if single else 9)
    root = config.state / "enrichment"
    audit = read_json(root / "item-history" / (hashlib.sha256(identity(item).encode()).hexdigest() + ".json"))
    assert audit["stage"] == "capture" and audit["result"]["phase"] == "capture"
    assert audit["result"]["reason"] == capture_message("obscured_or_clipped")
    assert "OCR and AI extraction did not run" in audit["events"][-1]["message"]
    assert ("remaining offers" in audit["events"][-1]["message"]) is not single
    assert not any(e["stage"] in {"ocr", "llm", "validation"} for e in events)
    assert "private DOM" not in str(audit)


def test_reconciliation_repairs_fresh_and_legacy_cached_model_fields_without_reinference(
    source, tmp_path, monkeypatch
):
    from grocery_pipeline.common.db import digest

    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    # This minimal capture fixture has no editable source columns. Verify
    # reconciliation independently of the separately tested application worker.
    monkeypatch.setattr(weekly, "apply_analysis", lambda *args, **kwargs: {"changes": [], "review": []})
    capture = weekly.capture
    date = "Valid Nov 12, 2026 — Nov 18, 2026"
    text = "Fixture Store\nApples 1 kg $2\n" + date

    def verified_capture(*args, **kwargs):
        result = capture(*args, **kwargs)
        for item in result["items"]:
            item["evidence"].update(
                source="flipp_item_popup",
                title=item["name"],
                source_item_id=item["source_item_id"],
                source_flyer_id=item["source_flyer_id"],
                text=text,
            )
        return result

    def model(*args):
        calls.append("llm")
        return {
            "status": "extracted",
            "fields": {
                "product": "Fixture Store",
                "category": "produce",
                "quantity_text": "1 kg",
                "price_text": "$2",
                "conditions": [date, date],
            },
        }

    monkeypatch.setattr(weekly, "capture", verified_capture)
    monkeypatch.setattr(weekly, "text_extract", model)
    monkeypatch.setattr(weekly, "ocr", lambda *args: {"text": text, "pages": [text]})
    result = weekly.run_weekly(config)
    assert result["enrichment_status"] == "done"
    directory = config.state / "enrichment" / result["snapshot"]
    cache = next((directory / "cache").glob("*.json"))
    cached = read_json(cache)
    value = cached["value"]
    assert value["fields"]["product"] == "Apples 1 kg" and value["fields"]["conditions"] == []
    assert value["model_fields"]["product"] == "Fixture Store" and value["issues"] == []
    assert value["field_origins"]["product"]
    legacy = {
        k: v for k, v in value.items() if k not in {"model_fields", "field_origins", "reconciliation_version"}
    }
    legacy["fields"] = value["model_fields"]
    legacy["issues"] = ["Product does not exactly agree with the verified source title."]
    atomic_json(cache, {"key": cached["key"], "value": legacy, "sha256": digest(legacy)})
    resumed = weekly.run_weekly(config)
    assert resumed["progress"]["cache_hits"] == 9 and calls.count("llm") == 9
    repaired = read_json(cache)["value"]
    assert repaired["fields"]["product"] == "Apples 1 kg" and repaired["issues"] == []
    assert repaired["model_fields"]["product"] == "Fixture Store"
