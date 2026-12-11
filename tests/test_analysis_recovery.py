"""Offline fault injection for actual stage recovery and user clarification."""

import hashlib
import json
import sqlite3
from unittest.mock import Mock

import pytest

from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.recovery import RecoveryConflict, inspect, prepare
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import config_for, hybrid, latest

pytest_plugins = ["tests.test_enrichment_capture"]


def setup(source, tmp_path, monkeypatch):
    browser = fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    application = Mock(return_value={"changes": [], "review": []})
    monkeypatch.setattr(weekly, "apply_analysis", application)
    return config, calls, browser, application


def request(config, item_id=11, text="", **updates):
    saved = inspect(config, item_id)
    return {
        "action": "retry",
        "item_id": item_id,
        "key": saved["key"],
        "scope": saved["scope"],
        "snapshot": saved["snapshot"],
        "revision": saved["revision"],
        "clarification": text,
        **updates,
    }


def test_resume_retains_completed_products_and_runs_only_failed_successors(source, tmp_path, monkeypatch):
    config, calls, browser, application = setup(source, tmp_path, monkeypatch)
    model = weekly.text_extract
    count = 0

    def fail_once(*args):
        nonlocal count
        count += 1
        if count == 1:
            raise ValueError("fixture invalid output")
        return model(*args)

    monkeypatch.setattr(weekly, "text_extract", fail_once)
    first = weekly.run_weekly(config)
    old = {r["key"]: r for r in latest(config)["items"] if r["status"] != "failed"}
    assert first["enrichment_status"] == "partial" and len(old) == 8
    application.reset_mock()
    ocr_before, llm_before = calls.count("ocr"), calls.count("llm")
    browser.clear()
    events = []
    resumed = weekly.run_weekly(config, events.append, action="resume")
    assert resumed["enrichment_status"] == "done" and resumed["snapshot"] == first["snapshot"]
    assert events[0]["completed"] == 9 and events[0]["checked"] == 8
    assert calls.count("ocr") == ocr_before and calls.count("llm") == llm_before + 1 and browser == []
    assert application.call_count == 1
    assert all(r == old[r["key"]] for r in latest(config)["items"] if r["key"] in old)


def test_cancel_after_extraction_reuses_its_durable_output(source, tmp_path, monkeypatch):
    config, calls, browser, _application = setup(source, tmp_path, monkeypatch)
    original = weekly.shortlist
    monkeypatch.setattr(weekly, "shortlist", Mock(side_effect=KeyboardInterrupt()))
    first = weekly.run_weekly(config)
    assert first["enrichment_status"] == "paused" and calls.count("llm") == 1
    monkeypatch.setattr(weekly, "shortlist", original)
    assert weekly.run_weekly(config, action="resume")["enrichment_status"] == "done"
    assert calls.count("llm") == calls.count("ocr") == 9
    assert len(browser) == 3


@pytest.mark.parametrize("phase", ["reference", "application"])
def test_late_failures_stay_retryable_without_repeating_extraction(source, tmp_path, monkeypatch, phase):
    config, calls, browser, application = setup(source, tmp_path, monkeypatch)
    if phase == "reference":
        monkeypatch.setattr(weekly, "shortlist", lambda *_: ("Apples", ["Apples"], None))
        operation = Mock(side_effect=RuntimeError("private diagnostic"))
        monkeypatch.setattr(weekly, "classify_reference", operation)
    else:
        operation = application
        operation.side_effect = RuntimeError("private diagnostic")
    first = weekly.run_weekly(config)
    assert first["enrichment_status"] == "partial" and first["progress"]["errors"] == 9
    report = latest(config)
    assert {r["phase"] for r in report["items"]} == {phase}
    assert all(r["stages"][phase] == "failed" for r in report["items"])
    assert "private diagnostic" not in json.dumps(report)
    operation.side_effect = None
    operation.return_value = (
        {"status": "abstained"} if phase == "reference" else {"changes": [], "review": []}
    )
    calls.clear()
    browser.clear()
    validated = Mock(wraps=weekly.application_candidates)
    monkeypatch.setattr(weekly, "application_candidates", validated)
    assert weekly.run_weekly(config, action="resume")["enrichment_status"] == "done"
    assert calls.count("ocr") == calls.count("llm") == 0 and browser == []
    assert validated.call_count == 0


def test_clarification_retries_only_its_weekly_record_and_keeps_original_ocr(source, tmp_path, monkeypatch):
    config, calls, browser, application = setup(source, tmp_path, monkeypatch)
    model = weekly.text_extract
    monkeypatch.setattr(weekly, "text_extract", Mock(side_effect=ValueError("bad model output")))
    first = weekly.run_weekly(config)
    old = {r["item_id"]: r for r in latest(config)["items"]}
    scope = prepare(config, request(config, text="One 1 kg package, not a multipack."))
    inputs = []

    def clarified(text, server):
        context = json.loads(text)
        inputs.append(context)
        assert context["user_clarification"] == "One 1 kg package, not a multipack."
        assert context["original_ocr"] == "Apples 1 kg $2"
        return model(context["original_ocr"], server)

    monkeypatch.setattr(weekly, "text_extract", clarified)
    application.reset_mock()
    browser.clear()
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    result = weekly.run_weekly(config, action="resume", recovery=scope)
    records = {r["item_id"]: r for r in latest(config)["items"]}
    assert result["snapshot"] == first["snapshot"] and result["progress"]["errors"] == 8
    assert len(inputs) == application.call_count == 1 and not browser
    assert application.call_args.kwargs["replacement"] is None
    assert records[11]["status"] == "needs_review" and records[11]["ocr"]["text"] == "Apples 1 kg $2"
    assert records[11]["clarification"]["text"] == inputs[0]["user_clarification"]
    assert all(records[i] == old[i] for i in old if i != 11)
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    saved = inspect(config, 11)
    assert saved["revision"] == scope["revision"] and saved["scope"] == "weekly"
    # Retry after an enqueue failure is idempotent and uses the saved revision.
    assert prepare(config, request(config, text=saved["clarification"])) == scope


def test_clarification_can_supply_text_after_empty_ocr_without_certifying_it(source, tmp_path, monkeypatch):
    config, calls, _browser, _application = setup(source, tmp_path, monkeypatch)
    monkeypatch.setattr(weekly, "ocr", lambda *_: {"text": "", "pages": [""]})
    first = weekly.run_weekly(config)
    assert first["progress"]["errors"] == 9
    assert {r["phase"] for r in latest(config)["items"]} == {"ocr"}
    scope = prepare(config, request(config, text="Apples 1 kg $2"))
    model_inputs = []

    def extract(text, _server):
        model_inputs.append(json.loads(text))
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

    monkeypatch.setattr(weekly, "text_extract", extract)
    weekly.run_weekly(config, action="resume", recovery=scope)
    result = next(r for r in latest(config)["items"] if r["item_id"] == 11)
    assert result["status"] == "checks_passed" and result["ocr"]["text"] == ""
    assert model_inputs[0]["user_clarification"] == "Apples 1 kg $2"
    assert not result["issues"]
    assert result["field_origins"]["quantity_text"].startswith("Used your explicit clarification")
    assert result["detail_evidence"]["ocr_excerpt"] == ""


def test_recovery_rejects_stale_source_revision_and_paths(source, tmp_path, monkeypatch):
    config, _calls, _browser, _application = setup(source, tmp_path, monkeypatch)
    weekly.run_weekly(config)
    original = request(config, text="Package size is clear.")
    with pytest.raises(ValueError):
        prepare(config, {**original, "snapshot": "../../escape"})
    with pytest.raises(ValueError):
        prepare(config, {**original, "clarification": "x" * 2001})
    prepare(config, original)
    with pytest.raises(RecoveryConflict):
        prepare(config, {**original, "clarification": "Someone else's draft"})
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET content_hash='changed' WHERE id=11")
    with pytest.raises(RecoveryConflict):
        prepare(config, request(config))


def test_catalog_change_reuses_ocr_and_extraction_but_rechecks_reference(source, tmp_path, monkeypatch):
    config, calls, browser, _application = setup(source, tmp_path, monkeypatch)
    first = weekly.run_weekly(config)
    with sqlite3.connect(config.statscan) as db:
        db.execute("CREATE TABLE ingest_runs(id INTEGER, generation_id TEXT)")
        db.execute("INSERT INTO ingest_runs VALUES(1,'new-catalog')")
    classifier = Mock(return_value={"status": "abstained"})
    monkeypatch.setattr(weekly, "shortlist", lambda *_: ("Apples", ["Apples"], None))
    monkeypatch.setattr(weekly, "classify_reference", classifier)
    calls.clear()
    browser.clear()
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["snapshot"] == first["snapshot"] and resumed["enrichment_status"] == "done"
    assert classifier.call_count == 9 and calls.count("ocr") == calls.count("llm") == 0 and not browser
    classifier.reset_mock()
    weekly.run_weekly(config, action="resume")
    assert classifier.call_count == 0  # Valid abstention is terminal.


def test_damaged_capture_is_repaired_instead_of_skipping_completed_product(source, tmp_path, monkeypatch):
    config, calls, browser, _application = setup(source, tmp_path, monkeypatch)
    result = weekly.run_weekly(config)
    directory = config.state / "enrichment" / result["snapshot"]
    image = next(directory.glob("captures/*/*.png"))
    image.write_bytes(b"damaged")
    browser.clear()
    assert weekly.run_weekly(config, action="resume")["enrichment_status"] == "done"
    assert len(browser) == 1 and image.read_bytes().startswith(b"\x89PNG")
    assert calls.count("llm") == 9


def test_application_receipt_survives_cancel_after_overlay_commit(config, tmp_path, monkeypatch):
    from grocery_pipeline.product_details import storage
    from tests.test_product_details import build_offer, model, verified_offer
    from grocery_pipeline.common.db import read_json

    key = build_offer(config)
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    text = "Apples\n115 g\n$4.99"
    monkeypatch.setattr(weekly, "ocr", lambda *_: {"text": text, "pages": [text]})
    monkeypatch.setattr(weekly, "text_extract", lambda *_: {"status": "extracted", "fields": model()})
    application = weekly.apply_analysis

    def interrupted(*args, **kwargs):
        application(*args, **kwargs)
        raise KeyboardInterrupt

    monkeypatch.setattr(weekly, "apply_analysis", interrupted)
    item = weekly.source_inventory(config.flyer, [1])[0]
    first = weekly.run_weekly(config, item_id=1, item_key=weekly.identity(item))
    assert first["enrichment_status"] == "paused"
    before = read_json(storage(config))["offers"][key["key"]]
    assert len(before["history"]) == 1 and before["analysis_receipts"]
    monkeypatch.setattr(weekly, "apply_analysis", application)
    resumed = weekly.run_weekly(config, action="resume", item_id=1, item_key=weekly.identity(item))
    assert resumed["enrichment_status"] == "done"
    assert read_json(storage(config))["offers"][key["key"]] == before


def test_recovery_supplies_manual_edits_and_keeps_them_during_application(config, tmp_path, monkeypatch):
    from grocery_pipeline.product_details import edit, storage
    from grocery_pipeline.common.db import read_json
    from tests.test_product_details import build_offer, model, verified_offer

    key = build_offer(config)
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    text = "Apples\n115 g\n$4.99"
    monkeypatch.setattr(weekly, "ocr", lambda *_: {"text": text, "pages": [text]})
    monkeypatch.setattr(
        weekly, "text_extract", lambda *_: {"status": "invalid_output", "reason": "fixture failure"}
    )
    item = weekly.source_inventory(config.flyer, [1])[0]
    weekly.run_weekly(config, item_id=1, item_key=weekly.identity(item))
    edit(
        config,
        {
            **key,
            "action": "edit",
            "revision": "",
            "fields": {"name": "My corrected apples", "quantity": {"text": "115 g", "mode": "package"}},
        },
    )
    scope = prepare(config, request(config, 1, "Check the package size."))
    model_inputs = []

    def clarified(text, *_):
        model_inputs.append(json.loads(text))
        return {"status": "extracted", "fields": model()}

    monkeypatch.setattr(weekly, "text_extract", clarified)
    result = weekly.run_weekly(
        config, action="resume", item_id=1, item_key=weekly.identity(item), recovery=scope
    )
    assert result["enrichment_status"] == "done"
    entry = read_json(storage(config))["offers"][key["key"]]
    assert entry["manual"]["name"] == "My corrected apples"
    assert model_inputs[0]["manual_product_corrections"]["quantity"]["text"] == "115 g"
    assert not entry.get("reference")


def test_targeted_scope_survives_the_durable_job_and_worker(source, tmp_path, monkeypatch):
    import os
    import signal
    from types import SimpleNamespace
    from grocery_pipeline import jobs

    config, _calls, _browser, _application = setup(source, tmp_path, monkeypatch)
    weekly.run_weekly(config)
    scope = prepare(config, request(config, text="Check the package size."))
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *a, **k: SimpleNamespace(pid=os.getpid()))
    job = jobs.enqueue(config, "enrichment", analysis_action="resume", analysis_recovery=scope)
    with pytest.raises(ValueError, match="Another analysis"):
        jobs.enqueue(config, "enrichment", analysis_action="resume", analysis_recovery=scope)
    with pytest.raises(ValueError, match="scope"):
        jobs.enqueue(
            config,
            "enrichment",
            analysis_action="resume",
            item_id=12,
            item_key="wrong",
            analysis_recovery=scope,
        )
    observed = []

    def run(config, progress, **kwargs):
        observed.append(kwargs)
        return {"message": "Recovered", "enrichment_status": "done", "snapshot": scope["snapshot"]}

    monkeypatch.setattr(weekly, "run_weekly", run)
    monkeypatch.setattr(signal, "signal", lambda *args: None)
    assert jobs.worker(config, job["id"])["status"] == "done"
    assert observed[0]["recovery"] == scope and observed[0]["action"] == "resume"
    assert "item_id" not in observed[0]


def test_clarification_revisions_remain_immutable_and_latest_run_is_required(source, tmp_path, monkeypatch):

    config, _calls, _browser, _application = setup(source, tmp_path, monkeypatch)
    weekly.run_weekly(config)
    first = prepare(config, request(config, text="One 500 g package."))
    directory = config.state / "enrichment" / first["snapshot"]
    history = directory / "clarifications" / "history" / (first["revision"] + ".json")
    original = history.read_bytes()
    prepare(config, request(config, text="One 750 g package."))
    assert prepare(config, request(config, text="One 500 g package."))["revision"] == first["revision"]
    assert history.read_bytes() == original
    stale = request(config, text="Another note")
    weekly.run_weekly(config, action="restart")
    with pytest.raises(RecoveryConflict):
        prepare(config, stale)


def test_reference_resume_stops_on_critical_model_start_failure(source, tmp_path, monkeypatch):
    from contextlib import contextmanager

    config, calls, _browser, _application = setup(source, tmp_path, monkeypatch)
    monkeypatch.setattr(weekly, "shortlist", lambda *_: ("Apples", ["Apples"], None))
    monkeypatch.setattr(
        weekly, "classify_reference", Mock(side_effect=RuntimeError("reference request failed"))
    )
    assert weekly.run_weekly(config)["enrichment_status"] == "partial"
    starts = []

    @contextmanager
    def broken(*args, **kwargs):
        starts.append(1)
        raise RuntimeError("private startup failure")
        yield

    monkeypatch.setattr(weekly, "vision_server", broken)
    calls.clear()
    result = weekly.run_weekly(config, action="resume")
    assert result["enrichment_status"] == "failed" and result["code"] == "runtime_start_failed"
    assert starts == [1] and calls == []


def test_reference_prompt_labels_clarification_as_unverified_data(monkeypatch):
    from grocery_pipeline.enrichment import reference

    observed = []

    def response(_server, content, *_args):
        observed.append(content[0]["text"])
        return {"message": {"content": '{"family":null}'}, "finish_reason": "stop"}, {}

    monkeypatch.setattr(reference, "chat_completion", response)
    result = reference.classify_reference(
        None,
        "Apples",
        ["Apples"],
        None,
        clarification={"text": "One 500 g package.", "manual": {"quantity": {"text": "500 g"}}},
    )
    assert result == {"status": "abstained"}
    assert '"user_input_unverified"' in observed[0] and '"name": "Apples"' in observed[0]
    assert "One 500 g package." in observed[0]


def test_successful_reference_retry_applies_new_reference_after_earlier_field_save(
    config, tmp_path, monkeypatch
):
    from grocery_pipeline.common.db import read_json
    from grocery_pipeline.product_details import storage
    from tests.test_product_details import build_offer, model, verified_offer

    key = build_offer(config)
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    text = "Apples\n115 g\n$4.99"
    monkeypatch.setattr(weekly, "ocr", lambda *_: {"text": text, "pages": [text]})
    monkeypatch.setattr(weekly, "text_extract", lambda *_: {"status": "extracted", "fields": model()})
    monkeypatch.setattr(weekly, "shortlist", lambda *_: ("Apples", ["Apples"], None))
    classifier = Mock(side_effect=RuntimeError("reference failed"))
    monkeypatch.setattr(weekly, "classify_reference", classifier)
    monkeypatch.setattr(
        weekly,
        "resolve_reference",
        lambda *_: ({"product_id": "fixture-apples", "series": "Apples, per kilogram"}, None),
    )
    first = weekly.run_weekly(config)
    assert first["enrichment_status"] == "partial"
    entry = read_json(storage(config))["offers"][key["key"]]
    assert entry["ai"]["price"] == 4.99 and not entry.get("reference")
    assert len(entry["analysis_receipts"]) == 1
    classifier.side_effect = None
    classifier.return_value = {"status": "confirmed", "family": "Apples", "series": "Apples, per kilogram"}
    assert weekly.run_weekly(config, action="resume")["enrichment_status"] == "done"
    saved = read_json(storage(config))["offers"][key["key"]]
    assert saved["reference"]["product_id"] == "fixture-apples"
    assert len(saved["analysis_receipts"]) == 2


@pytest.mark.parametrize("single", [False, True])
def test_clarification_overrides_old_ambiguity_and_updates_real_product(
    config, tmp_path, monkeypatch, single
):
    from grocery_pipeline.common.db import read_json
    from grocery_pipeline.product_details import storage
    from tests.test_product_details import build_offer, model, verified_offer

    key = build_offer(config)
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update({**verified_offer()["evidence"], "description": "100–115 g"})
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    original_ocr = "Apples\n100–115 g\n$4.99"
    monkeypatch.setattr(weekly, "ocr", Mock(return_value={"text": original_ocr, "pages": [original_ocr]}))
    monkeypatch.setattr(
        weekly,
        "text_extract",
        Mock(return_value={"status": "extracted", "fields": {**model(), "quantity_text": None}}),
    )
    item = weekly.source_inventory(config.flyer, [1])[0]
    args = {"item_id": 1, "item_key": weekly.identity(item)} if single else {}
    first = weekly.run_weekly(config, **args)
    assert first["progress"]["flagged"] == 1
    before = hashlib.sha256(config.flyer.read_bytes()).hexdigest()
    scope = prepare(config, request(config, 1, "These are Organic apples. One 500 g package costs $2.99."))
    extraction = Mock(
        return_value={
            "status": "extracted",
            "fields": {
                **model(),
                "product": "Organic apples",
                "quantity_text": "500 g",
                "price_text": "$2.99",
            },
        }
    )
    monkeypatch.setattr(weekly, "text_extract", extraction)
    result = weekly.run_weekly(config, action="resume", recovery=scope, **args)
    assert result["enrichment_status"] == "done" and result["progress"]["checked"] == 1
    entry = read_json(storage(config))["offers"][key["key"]]
    assert entry["ai"]["name"] == "Organic apples"
    assert entry["ai"]["price"] == 2.99
    assert entry["ai"]["quantity"]["text"] == "500 g"
    assert any("clarification" in change["reason"] for change in entry["history"][-1]["changes"])
    current = inspect(config, 1)
    assert current["clarification_applied"] and not current["review"]
    assert {"name", "price", "quantity"} <= set(current["applied_fields"])
    assert {"name", "price", "quantity"} <= set(current["clarified_fields"])
    assert "description" not in current["clarified_fields"]
    if not single:
        from grocery_pipeline.enrichment.overview import overview

        row = next(row for row in overview(config)["results"] if row["item_id"] == 1)
        assert row["name"] == "Organic apples" and row["recovery"]["snapshot"] == scope["snapshot"]
    assert extraction.call_count == 1 and weekly.ocr.call_count == 1
    context = json.loads(extraction.call_args.args[0])
    assert context["original_ocr"] == original_ocr
    assert hashlib.sha256(config.flyer.read_bytes()).hexdigest() == before
    # A later clarification invalidates extraction again and updates the same product.
    scope = prepare(config, request(config, 1, "Organic apples, one 750 g package for $2.99."))
    # The model repeats its previous extraction instead of the new correction.
    assert extraction.return_value["fields"]["quantity_text"] == "500 g"
    weekly.run_weekly(config, action="resume", recovery=scope, **args)
    assert extraction.call_count == 2 and weekly.ocr.call_count == 1
    assert read_json(storage(config))["offers"][key["key"]]["ai"]["quantity"]["text"] == "750 g"


@pytest.mark.parametrize(
    "text,quantity,price",
    [
        ("Please fix the package size.", "500 g", "$2.99"),
        ("Either 250 g or 500 g for $2.99 or $3.99.", "500 g", "$2.99"),
        ("Not 500 g. Not $2.99.", "500 g", "$2.99"),
        ("2 x 500 g, member price $2.99.", "500 g", "$2.99"),
    ],
)
def test_clarification_does_not_apply_guessed_or_still_ambiguous_values(text, quantity, price):
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    fields = {**model(), "quantity_text": quantity, "price_text": price}
    _, updates, _ = resolve(fields, model(), {"text": text})
    assert not updates


def test_clarification_rate_and_remaining_purchase_conditions():
    from grocery_pipeline.enrichment.clarification import resolve, remaining_issues
    from tests.test_product_details import model

    fields = {**model(), "quantity_text": "/lb", "price_text": "$2.99/lb"}
    corrected, updates, _ = resolve(fields, model(), {"text": "Apples $2.99/lb"})
    assert updates["quantity"]["mode"] == "rate" and updates["price"] == 2.99
    assert corrected["quantity_text"] == "/lb"
    assert remaining_issues(["Model omitted a source membership-price condition."], updates) == []


@pytest.mark.parametrize(
    "text,name,price,size,mode",
    [
        ("PORK SHOULDER, $2.3 per lb", "PORK SHOULDER", 2.30, "1 lb", "rate"),
        ("$2.30 per pound, not 20LB+", None, 2.30, "1 lb", "rate"),
        ("Price: $2.30/lb", None, 2.30, "1 lb", "rate"),
        ("The price is $8.99 per 1lb", None, 8.99, "1 lb", "rate"),
        ("Scallops, 1 unit for 4.54 kg at $299.99", "Scallops", 299.99, "4.54 kg", "package"),
        ("Yugurt, $6.99 for 750g.", "Yugurt", 6.99, "750 g", "package"),
        ("2,30 $/100 g", None, 2.30, "100 g", "rate"),
        (
            "20LB+ or 10 kg?\nPricing unit: lb\nName: Pork shoulder\nPrice: $2.30",
            "Pork shoulder",
            2.3,
            "1 lb",
            "rate",
        ),
        ("Package size: 12 each", None, None, "12 each", "package"),
    ],
)
def test_explicit_offer_overrides_disagreeing_model(text, name, price, size, mode):
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    original = {**model(), "quantity_text": "20LB+", "price_text": "$$2.30"}
    effective, updates, origins = resolve(original, original, {"text": text})
    assert updates.get("name") == name and updates.get("price") == price
    assert updates["quantity"]["text"] == size and updates["quantity"]["mode"] == mode
    assert effective["quantity_text"] != "20LB+" and "quantity_text" in origins
    assert original["quantity_text"] == "20LB+"


@pytest.mark.parametrize("text", ["20LB+", "20–25 lb", "per lb or per kg", "maybe 20 lb", "2 x 20 lb"])
def test_unresolved_user_quantity_remains_unapplied(text):
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    assert "quantity" not in resolve(model(), model(), {"text": text})[1]


@pytest.mark.parametrize(
    "text",
    ["Package size: 20LB+", "Pricing unit: lb\nPackage size: 20 lb", "Price: $2 or $4", "Name:", "Price: $0"],
)
def test_invalid_explicit_fields_explain_how_to_correct_the_draft(text):
    from grocery_pipeline.enrichment.clarification import validate_labels

    with pytest.raises(ValueError, match="Enter"):
        validate_labels(text)


def test_correct_one_offer_after_weekly_inventory_and_settings_change(source, tmp_path, monkeypatch):
    config, _, browser, application = setup(source, tmp_path, monkeypatch)
    selection = {"flyerIds": ["1", "2"], "categories": ["produce"]}
    weekly.run_weekly(config, selection=selection)
    previous = latest(config)
    scope = prepare(config, request(config, text="Pork shoulder, $2.3 per lb"))
    with sqlite3.connect(source) as db:
        db.execute("UPDATE flyers SET valid_to='2000-01-01' WHERE id=2")
    monkeypatch.setattr(weekly, "POLICY_VERSION", "changed")
    from tests.test_product_details import model

    monkeypatch.setattr(
        weekly,
        "text_extract",
        Mock(return_value={"status": "extracted", "fields": {**model(), "quantity_text": "20LB+"}}),
    )
    browser.clear()
    application.reset_mock()
    result = weekly.run_weekly(config, action="resume", recovery=scope)
    assert result["enrichment_status"] == "done" and not browser
    assert application.call_count == 1
    assert application.call_args.args[3]["quantity"]["mode"] == "rate"
    assert inspect(config, 11)["clarification_applied"]
    after = latest(config)
    for key in ("snapshot", "basis", "selection", "settings", "week", "total"):
        assert previous[key] == after[key]
    assert result["progress"]["total"] == result["progress"]["completed"] == previous["total"]

    def siblings(report):
        return {r["item_id"]: r for r in report["items"] if r["item_id"] != 11}

    assert siblings(previous) == siblings(after)
    assert weekly.run_weekly(config, action="resume")["code"] == "analysis_selection_unavailable"
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET content_hash='different' WHERE id=11")
    assert weekly.run_weekly(config, action="resume", recovery=scope)["code"] == "resume_item_changed"
    assert application.call_count == 1


def test_saved_clarification_follows_only_its_unchanged_offer_into_new_runs(source, tmp_path, monkeypatch):
    config, _, _, _ = setup(source, tmp_path, monkeypatch)
    weekly.run_weekly(config)
    text = "Pricing unit: pound\nPrice: $2.3"
    scope = prepare(config, request(config, text=text))
    from tests.test_product_details import model

    monkeypatch.setattr(weekly, "text_extract", Mock(return_value={"status": "extracted", "fields": model()}))
    weekly.run_weekly(config, action="restart")
    current = inspect(config, 11)
    assert current["snapshot"] != scope["snapshot"] and current["clarification_applied"]
    assert current["clarification"] == text
    assert inspect(config, 12)["clarification"] == ""
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET content_hash='changed' WHERE id=11")
    weekly.run_weekly(config, action="restart")
    assert inspect(config, 11)["clarification"] == ""


def test_clarified_extraction_uses_precedence_prompt_without_changing_normal_prompt(monkeypatch):
    from grocery_pipeline.enrichment import extract

    transport = Mock(return_value={"status": "extracted"})
    monkeypatch.setattr(extract, "vision", transport)
    text = json.dumps(
        {
            "user_clarification": "Apples 500 g $2.99",
            "manual_product_corrections": {},
            "original_ocr": "Apples 250-500 g",
        }
    )
    extract.text_extract(text, None)
    assert transport.call_args.kwargs["ocr_text"] == text
    assert "take precedence" in transport.call_args.kwargs["text_prompt"]
    assert "take precedence" not in extract.TEXT_PROMPT


def test_current_audit_without_snapshot_starts_an_individual_analysis_with_clarification(
    source, tmp_path, monkeypatch
):
    import os
    from types import SimpleNamespace

    from grocery_pipeline import jobs
    from grocery_pipeline.common.db import atomic_json, read_json
    from grocery_pipeline.enrichment.history import identity, record

    config, calls, _, application = setup(source, tmp_path, monkeypatch)
    root = config.state / "enrichment"
    current = weekly.source_inventory(source, [11])[0]
    record(root, current, "validation", "succeeded", result={"status": "needs_review"})
    atomic_json(root / "latest.json", {"snapshot": "a" * 64})
    prior_week = (root / "latest.json").read_bytes()

    state = inspect(config, 11)
    assert state["fresh"] is True and state["scope"] == "item"
    draft = "One 500 g package for $2."
    recovery = prepare(config, request(config, text=draft))
    assert recovery["fresh"] is True
    assert inspect(config, 11)["clarification"] == draft
    with monkeypatch.context() as enqueue_mock:
        enqueue_mock.setattr(jobs.subprocess, "Popen", lambda *a, **k: SimpleNamespace(pid=os.getpid()))
        job = jobs.enqueue(
            config,
            "enrichment",
            analysis_action="restart",
            item_id=11,
            item_key=identity(current),
            analysis_recovery=recovery,
        )
    assert job["analysis_recovery"] == recovery
    model = weekly.text_extract
    extract = Mock(side_effect=lambda data, server: model(json.loads(data)["original_ocr"], server))
    monkeypatch.setattr(weekly, "text_extract", extract)
    result = weekly.run_weekly(
        config,
        action="restart",
        item_id=11,
        item_key=identity(current),
        recovery=recovery,
    )
    assert result["enrichment_status"] == "done"
    assert calls.count("ocr") == extract.call_count == application.call_count == 1
    assert json.loads(extract.call_args.args[0])["user_clarification"] == draft
    assert application.call_args.kwargs["replacement"] is None
    assert (root / "latest.json").read_bytes() == prior_week
    after = inspect(config, 11)
    assert not after.get("fresh") and after["snapshot"] == result["snapshot"]
    assert after["clarification"] == draft and after["clarification_applied"]
    report = read_json(root / "item-runs" / "11" / result["snapshot"] / "report.json")
    assert report["keep_manual_corrections"] is True


def test_validation_policy_change_reuses_saved_extraction(source, tmp_path, monkeypatch):
    from grocery_pipeline.enrichment import checkpoints

    config, calls, browser, application = setup(source, tmp_path, monkeypatch)
    weekly.run_weekly(config)
    application.reset_mock()
    calls.clear()
    browser.clear()
    monkeypatch.setattr(weekly, "VALIDATION_VERSION", "new-validation")
    monkeypatch.setattr(checkpoints, "VALIDATION_VERSION", "new-validation")
    result = weekly.run_weekly(config, action="resume")
    assert result["enrichment_status"] == "done"
    assert not calls and not browser
    assert application.call_count == 9


def test_corrected_name_is_used_for_catalog_shortlist_and_final_reference(
    config, archive, tmp_path, monkeypatch
):
    from grocery_pipeline.common.db import read_json
    from grocery_pipeline.product_details import storage
    from grocery_pipeline.statscan.load import refresh
    from tests.test_product_details import build_offer, model, verified_offer

    key = build_offer(config)
    refresh(config, replay=archive())
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    capture = weekly.capture

    def verified(*args, **kwargs):
        manifest = capture(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", verified)
    monkeypatch.setattr(weekly, "ocr", lambda *_: {"text": "Apples\n115 g\n$4.99\nou"})
    monkeypatch.setattr(weekly, "text_extract", Mock(return_value={"status": "extracted", "fields": model()}))
    titles = []

    def classify(server, title, names, expected, **kwargs):
        titles.append(title)
        assert "Apples" in names and expected["display_name"] == "Apples"
        return {"status": "confirmed", "family": "Apples", "series": expected["original_label"]}

    monkeypatch.setattr(weekly, "classify_reference", classify)
    weekly.run_weekly(config)
    scope = prepare(config, request(config, 1, "Name: Apples fresh\nPackage size: 500 g\nPrice: $2.99"))
    result = weekly.run_weekly(config, action="resume", recovery=scope)
    assert result["enrichment_status"] == "done"
    assert titles == ["Apples", "Apples fresh"]
    entry = read_json(storage(config))["offers"][key["key"]]
    assert entry["ai"]["name"] == "Apples fresh"
    assert entry["reference"]["series"] == "Apples, per kilogram"
    assert not inspect(config, 1)["review"]


@pytest.mark.parametrize("terms", ["when you buy 2", "minimum 2", "with purchase of $20", "2 for $4.99"])
def test_explicit_price_and_quantity_clarification_ignores_purchase_terms(terms):
    from grocery_pipeline.enrichment.clarification import resolve, merge_candidates, remaining_issues
    from tests.test_product_details import model

    _, updates, _ = resolve(model(), model(), {"text": f"Price: $4.99\nPackage size: 115 g\n{terms}"})
    assert updates["price"] == 4.99 and updates["quantity"]["text"] == "115 g"
    obsolete = [
        "Purchase condition is not copied from OCR evidence.",
        "Purchase conditions include validity dates or unrelated date text.",
        "Model repeated conditions.",
        "Check possible purchase conditions before using these prices or quantities.",
        "Price basis needs confirmation for ‘Minimum 2’.",
    ]
    assert remaining_issues(obsolete, {}) == []
    assert merge_candidates({}, {}, obsolete, {})[2] == []


@pytest.mark.parametrize(
    "text,name,price,size,mode",
    [
        ("These are navel oranges at $0.84 per pound.", "navel oranges", 0.84, "1 lb", "rate"),
        ("This is Organic apples in a 500 gram bag for $2.99.", "Organic apples", 2.99, "500 g", "package"),
        ("Boneless chicken thighs.", "Boneless chicken thighs", None, None, None),
        ("It's 2% milk in a 2 L carton for $4.99.", "2% milk", 4.99, "2 L", "package"),
        ("These are navel oranges. They cost $0.84 per lb.", "navel oranges", 0.84, "1 lb", "rate"),
        ("Pork shoulder sold by the pound costs 2.30 dollars.", "Pork shoulder", 2.30, "1 lb", "rate"),
        ("Pound cake, 500 g for $4.99", "Pound cake", 4.99, "500 g", "package"),
        ("It's a 500 gram bag of organic apples for $2.99.", "organic apples", 2.99, "500 g", "package"),
        ("Checkers apples", "Checkers apples", None, None, None),
    ],
)
def test_plain_product_description_overrides_a_disagreeing_model(text, name, price, size, mode):
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    original = {**model(), "product": "Incorrect OCR title", "quantity_text": "100-500 g"}
    fields, updates, _ = resolve(original, original, {"text": text})
    assert fields["product"] == updates["name"] == name
    assert updates.get("price") == price
    if size:
        assert updates["quantity"]["text"] == size and updates["quantity"]["mode"] == mode
    else:
        assert "quantity" not in updates
    assert original["product"] == "Incorrect OCR title"


def test_product_description_category_uses_the_corrected_identity():
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    fields, updates, _ = resolve(model(), model(), {"text": "Boneless chicken thighs"})
    assert fields["category"] == updates["category"] == "meat"


@pytest.mark.parametrize(
    "text,target",
    [
        ("Reference: Oranges", "Oranges"),
        ("Reference category: Pork shoulder cuts", "Pork shoulder cuts"),
        ("Compare with Mini cucumbers.", "Mini cucumbers"),
        ("Use the Oranges reference.", "Oranges"),
        ("These are mini cucumbers. Use Mini cucumbers as the reference.", "Mini cucumbers"),
        ("The reference should be StatCan Oranges.", "Oranges"),
        ("Reference: My apple reference", "My apple reference"),
    ],
)
def test_reference_requests_are_separate_from_product_corrections(text, target):
    from grocery_pipeline.enrichment.clarification import reference_query, resolve, validate_labels
    from tests.test_product_details import model

    validate_labels(text)
    assert reference_query(text) == target
    updates = resolve(model(), model(), {"text": text})[1]
    if text.startswith("These are"):
        assert updates["name"] == "mini cucumbers"
    else:
        assert not updates


def test_reference_series_quantity_cannot_override_the_flyer_quantity():
    from grocery_pipeline.enrichment.clarification import reference_query, resolve, validate_labels
    from tests.test_product_details import model

    text = "Price: $2.99\nReference: Milk, 2 litres"
    assert reference_query(text) == "Milk, 2 litres"
    assert resolve(model(), model(), {"text": text})[1] == {"price": 2.99}
    for text in ("Reference:", "Reference: Apples\nReference: Oranges"):
        with pytest.raises(ValueError):
            validate_labels(text)


def test_reference_only_retry_does_not_require_model_reference_classification(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    weekly.run_weekly(config)
    scope = prepare(config, request(config, text="Use Apples as the reference."))
    monkeypatch.setattr(
        weekly,
        "text_extract",
        Mock(
            return_value={
                "status": "extracted",
                "fields": {
                    "product": "Apples 1 kg",
                    "category": "produce",
                    "price_text": "$2",
                    "quantity_text": "1 kg",
                    "conditions": [],
                },
            }
        ),
    )
    classify = Mock(side_effect=AssertionError("Explicit references do not need model classification"))
    monkeypatch.setattr(weekly, "classify_reference", classify)
    monkeypatch.setattr(weekly, "shortlist", Mock(side_effect=AssertionError("No model shortlist is needed")))
    result = weekly.run_weekly(config, action="resume", recovery=scope)
    assert result["enrichment_status"] == "done"
    classify.assert_not_called()
    saved = inspect(config, 11)
    assert saved["clarification_applied"] and saved["reference_query"] == "Apples"
    assert all("No clear product detail" not in note for note in saved["review"])


@pytest.mark.parametrize(
    "text", ["Please fix the name.", "Maybe apples or pears", "2 x 500 g", "$4.99", "500 g"]
)
def test_plain_description_does_not_invent_a_product_name(text):
    from grocery_pipeline.enrichment.clarification import resolve
    from tests.test_product_details import model

    assert "name" not in resolve(model(), model(), {"text": text})[1]
