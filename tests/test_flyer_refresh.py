"""Exercise the real flyer CLI and worker with offline HTTP responses."""

from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

import pytest

from grocery_pipeline import flyers, jobs
from grocery_pipeline.common.db import atomic_json, read_json, readonly


@pytest.fixture
def offline_flyers(config, monkeypatch, tmp_path):
    # Only subprocess HTTP is substituted. Parsing, source writes and progress use the real CLI.
    shim = tmp_path / "http-fixture"
    shim.mkdir()
    (shim / "sitecustomize.py").write_text("""
import os
import time
import requests
sleep = time.sleep
time.sleep = lambda _: None
class Response:
    def __init__(self, data): self.data = data
    def raise_for_status(self): pass
    def json(self): return self.data
def get(self, url, **kwargs):
    if os.environ.get('FIXTURE_HTTP_LOG'):
        with open(os.environ['FIXTURE_HTTP_LOG'], 'a') as log: log.write(url + '\\n')
    if url.endswith('/data'):
        return Response({'flyers': [
            {'id': n, 'merchant': 'Fixture Market ' + str(n), 'name': 'Groceries',
             'categories': ['Groceries'], 'valid_from': '2020-01-01', 'valid_to': '2099-01-01'}
            for n in (1, 2)]})
    if '/flyers/' in url and url.endswith('/flyer_items'):
        if '/2/' in url and os.environ.get('FIXTURE_PROGRESS_ACK'):
            for _ in range(1000):
                if os.path.exists(os.environ['FIXTURE_PROGRESS_ACK']): break
                sleep(0.01)
            else: raise ValueError('Worker did not observe progress before the next flyer')
        if '/2/' in url and os.environ.get('FIXTURE_FAIL_STORE'):
            raise ValueError('private upstream failure at SECRET_INTERNAL_URL')
        return Response([{'id': 'apple', 'name': 'Apples 1 kg', 'price': 2}])
    raise AssertionError('Unexpected HTTP request; offline fixture forbids network')
requests.Session.get = get
""")
    monkeypatch.setenv("PYTHONPATH", os.pathsep.join([str(shim), str(Path.cwd())]))
    monkeypatch.setenv("FLYER_REFRESH_ENABLED", "1")
    monkeypatch.setenv("FLYER_LOCATIONS", "K1N7K8:ottawa-on")
    monkeypatch.setenv("BENCHMARK_AFTER_INGEST", "0")
    return config


@pytest.mark.parametrize("partial", [False, True])
def test_worker_runs_real_ingest_and_publishes_committed_live_counts(offline_flyers, monkeypatch, partial):
    config = offline_flyers
    acknowledgement = config.state / "progress-observed"
    monkeypatch.setenv("FIXTURE_PROGRESS_ACK", str(acknowledgement))
    if partial:
        monkeypatch.setenv("FIXTURE_FAIL_STORE", "1")
    identifier = str(uuid.uuid4())
    record = config.state / "jobs" / f"{identifier}.json"
    atomic_json(record, {"id": identifier, "dataset": "flyers", "status": "queued", "force": False})
    saved = []
    commands = []
    original_publish, original_popen = jobs.atomic_json, subprocess.Popen

    def publish(path, value):
        original_publish(path, value)
        progress = value.get("progress", {})
        if progress.get("stage") == "saved":
            with readonly(config.flyer) as db:
                assert db.execute("SELECT COUNT(*) FROM items").fetchone()[0] >= progress["items_written"]
            acknowledgement.write_text("observed")
            saved.append(read_json(record)["progress"].copy())

    def popen(command, **kwargs):
        commands.append((command, kwargs["env"]))
        return original_popen(command, **kwargs)

    monkeypatch.setattr(jobs, "atomic_json", publish)
    monkeypatch.setattr(subprocess, "Popen", popen)
    result = jobs.worker(config, identifier)
    expected = 1 if partial else 2
    assert result["status"] == "done", result
    assert result["result"]["flyer_status"] == ("partial" if partial else "ok")
    assert result["progress"]["flyers_fetched"] == expected
    assert result["progress"]["items_written"] == expected
    assert result["progress"]["errors"] == int(partial)
    assert [event["flyers_fetched"] for event in saved] == list(range(1, expected + 1))
    assert any(event["stage"] == "fetching" for event in result["events"])
    assert "SECRET_INTERNAL_URL" not in json.dumps(result)
    assert len(commands) == 1
    assert commands[0][0][2:] == ["flyer_ingest.py", "--db", str(config.flyer), "--progress-json"]
    assert commands[0][1]["BENCHMARK_AFTER_INGEST"] == "0"
    with readonly(config.flyer) as db:
        assert db.execute("SELECT status FROM fetch_runs").fetchone()[0] == ("partial" if partial else "ok")


def test_plain_and_progress_cli_preserve_source_values(offline_flyers, tmp_path):
    def run(name, progress):
        database = tmp_path / name
        result = subprocess.run(
            [
                sys.executable,
                "flyer_ingest.py",
                "--db",
                str(database),
                "--delay",
                "0",
                *(["--progress-json"] if progress else []),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        with readonly(database) as db:
            values = [
                tuple(row)
                for row in db.execute(
                    "SELECT name,price,category,storage,calc_unit,calc_unit_price,calc_basis FROM items ORDER BY id"
                )
            ]
        return result, values

    plain, before = run("plain.db", False)
    progress, after = run("progress.db", True)
    assert before == after
    assert plain.stdout == ""
    events = [json.loads(line) for line in progress.stdout.splitlines()]
    assert events[0]["stage"] == "listing"
    assert events[-1]["stage"] == "complete"
    assert events[-1]["flyers_fetched"] == 2


def test_worker_matches_once_and_keeps_flyer_success_on_matching_failure(offline_flyers, monkeypatch):
    from grocery_pipeline.matcher import persist

    config = offline_flyers
    config.statscan.touch()
    calls = []

    def fail(*args):
        calls.append(True)
        raise RuntimeError("matching unavailable")

    monkeypatch.setattr(persist, "rebuild", fail)
    result = jobs.execute(config, "flyers")
    assert len(calls) == 1
    assert result["flyer_status"] == "ok"
    assert result["matching_error"] == "matching unavailable"
    assert "flyer data is saved" in result["message"]


def test_ingest_timeout_stops_the_child(config, monkeypatch):
    original = subprocess.Popen
    children = []

    def popen(_command, **kwargs):
        child = original([sys.executable, "-c", "import time; time.sleep(10)"], **kwargs)
        children.append(child)
        return child

    monkeypatch.setattr(subprocess, "Popen", popen)
    monkeypatch.setattr(flyers, "INGEST_TIMEOUT", 0.1)
    with pytest.raises(TimeoutError, match="timed out"):
        flyers.ingest(config)
    assert children[0].poll() is not None


def test_progress_is_allowlisted_bounded_and_rejects_invalid_counters():
    event = {
        "stage": "saved",
        "message": "x" * 500,
        "current_store": "y" * 500,
        "flyers_fetched": 1,
        "items_written": 2,
        "items_removed": 0,
        "errors": 0,
        "private_path": "/private/test",
    }
    safe = flyers.public_progress(event)
    assert len(safe["message"]) == 240 and len(safe["current_store"]) == 100
    assert "private_path" not in safe
    assert flyers.public_progress({**event, "stage": []}) is None
    assert flyers.public_progress({**event, "errors": -1}) is None
    assert flyers.public_progress({**event, "errors": True}) is None


def test_enqueue_does_not_attach_different_location(config, monkeypatch):
    identifier = str(uuid.uuid4())
    atomic_json(config.state / "flyers.active.json", {"id": identifier})
    atomic_json(
        config.state / "jobs" / (identifier + ".json"),
        {
            "id": identifier,
            "status": "running",
            "pid": os.getpid(),
            "flyer_locations": "K1A0B1",
        },
    )
    monkeypatch.setenv("FLYER_LOCATIONS", "M5V2T6")
    with pytest.raises(ValueError, match="Another location"):
        jobs.enqueue(config, "flyers")
    monkeypatch.setenv("FLYER_LOCATIONS", "K1A0B1")
    assert jobs.enqueue(config, "flyers")["id"] == identifier


def test_metadata_discovery_never_fetches_items_or_opens_source_databases(
    offline_flyers, monkeypatch, tmp_path
):
    config = offline_flyers
    requests = tmp_path / "http.log"
    monkeypatch.setenv("FIXTURE_HTTP_LOG", str(requests))
    result = subprocess.run(
        [sys.executable, "-m", "grocery_pipeline.flyer_catalog"], capture_output=True, text=True, check=True
    )
    catalog = json.loads(result.stdout)
    assert catalog["locations"] == ["K1N7K8"]
    assert [flyer["id"] for flyer in catalog["flyers"]] == ["1", "2"]
    assert requests.read_text().count("/data\n") == 1
    assert "flyer_items" not in requests.read_text()
    assert not any(path.exists() for path in [config.flyer, config.statscan, config.benchmark, config.state])


def test_saved_worker_selection_limits_requests_and_writes_and_keeps_prior_offers(
    offline_flyers, monkeypatch, tmp_path
):
    config = offline_flyers
    # Seed a prior store's offer, then select only the other store on the next update.
    jobs.execute(config, "flyers", flyer_ids=["2"])
    requests = tmp_path / "http.log"
    monkeypatch.setenv("FIXTURE_HTTP_LOG", str(requests))
    identifier = str(uuid.uuid4())
    record = config.state / "jobs" / f"{identifier}.json"
    atomic_json(record, {"id": identifier, "dataset": "flyers", "status": "queued", "flyer_ids": ["1"]})
    result = jobs.worker(config, identifier)
    assert result["status"] == "done"
    assert result["progress"]["flyers_fetched"] == 1
    assert result["progress"]["items_written"] == 1
    assert "/flyers/1/flyer_items" in requests.read_text()
    assert "/flyers/2/" not in requests.read_text()
    with readonly(config.flyer) as db:
        assert db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 2
        assert db.execute("SELECT flyers_fetched FROM fetch_runs ORDER BY id DESC LIMIT 1").fetchone()[0] == 1


@pytest.mark.parametrize("ids", [[], [""], ["../1"], [1], "1", ["x" * 129], ["1"] * 2001])
def test_explicit_invalid_selection_fails_before_subprocess_or_writes(config, ids):
    with pytest.raises(ValueError, match="Select at least one"):
        flyers.ingest(config, flyer_ids=ids)
    assert not config.flyer.exists()


def test_enqueue_separates_flyer_selections_and_saves_canonical_scope(config, monkeypatch):
    identifier = str(uuid.uuid4())
    atomic_json(config.state / "flyers.active.json", {"id": identifier})
    job = {"id": identifier, "status": "running", "pid": os.getpid(), "flyer_ids": ["1", "2"]}
    atomic_json(config.state / "jobs" / f"{identifier}.json", job)
    assert jobs.enqueue(config, "flyers", flyer_ids=["2", "1", "1"])["id"] == identifier
    for selected in (["1"], None):
        with pytest.raises(ValueError, match="Another flyer selection"):
            jobs.enqueue(config, "flyers", flyer_ids=selected)


def test_catalog_includes_upcoming_and_deduplicates_locations(monkeypatch):
    import requests
    from grocery_pipeline.flyer_catalog import discover

    source = [
        {"id": "current", "merchant": "Market", "name": "Weekly", "categories": ["Groceries"]},
        {"id": "expired", "merchant": "Market", "categories": ["Groceries"], "valid_to": "2000-01-01"},
        {"id": "future", "merchant": "Market", "categories": ["Groceries"], "valid_from": "2099-01-01"},
        {"id": "other", "merchant": "Market", "categories": ["Electronics"]},
        {"id": "malformed", "categories": ["Groceries"]},
        None,
    ]
    calls = []

    def listing(session, postal):
        calls.append(postal)
        return {"flyers": source}

    monkeypatch.setattr("grocery_pipeline.flyer_catalog.fetch_flyers", listing)
    result = discover(["K1N7K8", "K1A0B1"], requests.Session())
    assert calls == ["K1N7K8", "K1A0B1"]
    assert result["locations"] == ["K1A0B1", "K1N7K8"]
    assert [flyer["id"] for flyer in result["flyers"]] == ["current", "future"]


def test_explicit_upcoming_selection_downloads_without_changing_legacy_window(
    offline_flyers, monkeypatch, tmp_path
):
    """An upcoming flyer can be deliberately selected; omitted filters stay current-only."""
    shim = Path(os.environ["PYTHONPATH"].split(os.pathsep)[0]) / "sitecustomize.py"
    shim.write_text(shim.read_text().replace("'valid_from': '2020-01-01'", "'valid_from': '2098-01-01'"))
    requests = tmp_path / "upcoming-http.log"
    monkeypatch.setenv("FIXTURE_HTTP_LOG", str(requests))
    assert flyers.ingest(offline_flyers) == 2
    assert "flyer_items" not in requests.read_text()
    jobs.execute(offline_flyers, "flyers", flyer_ids=["1"])
    assert "/flyers/1/flyer_items" in requests.read_text()
    assert "/flyers/2/flyer_items" not in requests.read_text()
