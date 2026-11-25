"""Weekly selection reaches capture/inference and remains fixed on resume."""

import sqlite3
from types import SimpleNamespace

import pytest

from grocery_pipeline import jobs
from grocery_pipeline.common.db import read_json
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.selection import validate_selection
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import config_for, hybrid, latest

pytest_plugins = ["tests.test_enrichment_capture"]


@pytest.mark.parametrize(
    "value",
    [
        None,
        {},
        {"flyerIds": [], "categories": ["produce"]},
        {"flyerIds": ["1"], "categories": []},
        {"flyerIds": ["../1"], "categories": ["produce"]},
        {"flyerIds": ["1"], "categories": ["invented"]},
        {"flyerIds": ["1"], "categories": [None]},
        {"flyerIds": ["1"], "categories": ["produce"], "path": "/private"},
    ],
)
def test_invalid_selection_is_rejected(value):
    with pytest.raises(ValueError):
        validate_selection(value)


def test_exact_flyer_scope_and_resume_reuse_completed_results(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    captured = []
    original = weekly.capture

    def capture(*args, **kwargs):
        captured.extend(kwargs["selected"])
        return original(*args, **kwargs)

    monkeypatch.setattr(weekly, "capture", capture)
    result = weekly.run_weekly(
        config, action="start", selection={"flyerIds": ["1", "1"], "categories": ["produce"]}
    )
    report = latest(config)
    assert result["enrichment_status"] == "done"
    assert report["selection"] == {"flyerIds": ["1"], "categories": ["produce"]}
    assert {item["item_id"] for item in captured} == {11, 12, 13}
    assert all(item["analysis_categories"] == ["produce"] for item in captured)
    assert calls.count("llm") == 3
    calls.clear()
    resumed = weekly.run_weekly(config, action="resume")
    assert resumed["snapshot"] == result["snapshot"]
    assert resumed["progress"]["total"] == resumed["progress"]["cache_hits"] == 3
    assert calls == []
    changed = weekly.run_weekly(
        config, action="resume", selection={"flyerIds": ["2"], "categories": ["produce"]}
    )
    assert changed["code"] == "resume_source_changed"
    assert latest(config)["snapshot"] == result["snapshot"]


def test_opt_in_category_reaches_inference_but_default_scope_stays_conservative(
    source, tmp_path, monkeypatch
):
    fake_browser(monkeypatch)
    calls = hybrid(monkeypatch)
    config = config_for(source, tmp_path)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET category='pantry' WHERE flyer_id=1")
    original = weekly.text_extract

    def model(*args, **kwargs):
        result = original(*args, **kwargs)
        result["fields"]["category"] = "pantry"
        return result

    monkeypatch.setattr(weekly, "text_extract", model)
    result = weekly.run_weekly(
        config, action="start", selection={"flyerIds": ["1"], "categories": ["pantry"]}
    )
    assert result["progress"]["total"] == calls.count("llm") == 3
    assert latest(config)["settings"]["categories"] == ["pantry"]
    assert (
        weekly.analysis_exclusion(config, weekly.source_inventory(source, [11])[0]) == "unsupported_category"
    )


def test_unknown_selected_flyer_never_captures_or_preflights(source, tmp_path, monkeypatch):
    config = config_for(source, tmp_path)
    monkeypatch.setattr(weekly, "preflight", lambda *_: pytest.fail("Selection reached inference setup"))
    result = weekly.run_weekly(
        config, action="start", selection={"flyerIds": ["unknown"], "categories": ["produce"]}
    )
    assert result["code"] == "analysis_selection_unavailable"
    assert not (config.state / "enrichment" / "latest.json").exists()


def test_queue_canonicalizes_scope_and_rejects_other_active_selections(source, tmp_path, monkeypatch):
    config = config_for(source, tmp_path)
    monkeypatch.setattr(jobs.subprocess, "Popen", lambda *args, **kwargs: SimpleNamespace(pid=12345))
    monkeypatch.setattr(jobs, "alive", lambda *_: True)
    scope = {"flyerIds": ["2", "1", "1"], "categories": ["pantry", "produce"]}
    job = jobs.enqueue(config, "enrichment", analysis_selection=scope)
    saved = read_json(config.state / "jobs" / (job["id"] + ".json"))
    assert saved["analysis_selection"] == {"flyerIds": ["1", "2"], "categories": ["pantry", "produce"]}
    with pytest.raises(ValueError, match="Another analysis selection"):
        jobs.enqueue(config, "enrichment", analysis_selection={"flyerIds": ["1"], "categories": ["produce"]})
