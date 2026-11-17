from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
import sqlite3
from pathlib import Path

import pytest

from grocery_pipeline.common.db import lock
from grocery_pipeline.enrichment import capture as pilot


@pytest.fixture
def source(tmp_path, monkeypatch):
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "item-categories.json"))
    file = tmp_path / "flyers.db"
    instant = datetime.now(timezone.utc)
    start = (instant - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")
    end = (instant + timedelta(days=2)).strftime("%Y-%m-%d %H:%M:%S")
    with sqlite3.connect(file) as db:
        db.executescript("""
          CREATE TABLE merchants(id INTEGER PRIMARY KEY,name TEXT);
          CREATE TABLE flyers(id INTEGER PRIMARY KEY,source_flyer_id TEXT,flyer_url TEXT,
            valid_from TEXT,valid_to TEXT,merchant_id INTEGER);
          CREATE TABLE items(id INTEGER PRIMARY KEY,flyer_id INTEGER,source_item_id TEXT,
            name TEXT,brand TEXT,price REAL,item_url TEXT,content_hash TEXT,raw_json TEXT,
            valid_from TEXT,valid_to TEXT,category TEXT DEFAULT 'produce');
        """)
        db.execute("INSERT INTO merchants VALUES(1,'Fixture Store')")
        for flyer in range(1, 4):
            db.execute(
                "INSERT INTO flyers VALUES(?,?,?,?,?,1)",
                (flyer, str(flyer), f"https://flipp.com/en-ca/flyer/{flyer}", start, end),
            )
            for n in range(1, 4):
                identifier = flyer * 10 + n
                raw = json.dumps({"valid_from": start[:10], "valid_to": end[:10]})
                db.execute(
                    "INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,'produce')",
                    (
                        identifier,
                        flyer,
                        str(identifier),
                        "Apples 1 kg",
                        None,
                        2,
                        f"https://flipp.com/en-ca/item/{identifier}",
                        "source-hash",
                        raw,
                        start,
                        end,
                    ),
                )
    return file


def fake_browser(monkeypatch):
    calls = []

    class Browser:
        returncode = 0

        def __init__(self, *args, **kwargs):
            calls.append(args)
            self.stdin = self
            self.stdout = []

        def write(self, raw):
            request = json.loads(raw)
            for item in request["items"]:
                data = b"\x89PNG\r\n\x1a\nfixture"
                filename = item["key"] + ".png"
                Path(request["directory"], filename).write_bytes(data)
                result = {
                    "kind": "result",
                    "key": item["key"],
                    "item_id": item["item_id"],
                    "status": "captured",
                    "code": "review_required",
                    "message": "Review capture",
                    "screenshot": filename,
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "evidence": {"description": "1 kg"},
                    "duration_ms": 1,
                }
                self.stdout.append(json.dumps(result) + "\n")

        def close(self):
            pass

        def wait(self, timeout=None):
            return self.returncode

        def poll(self):
            return self.returncode

    monkeypatch.setattr(pilot.subprocess, "Popen", Browser)
    return calls


def test_inventory_balances_flyers_and_preserves_sources(source):
    before = hashlib.sha256(source.read_bytes()).hexdigest()
    rows = pilot.inventory(source, 6, 3)
    assert len(rows) == 6
    assert [r["source_flyer_id"] for r in rows] == ["1", "2", "3", "1", "2", "3"]
    assert len({r["key"] for r in rows}) == 6
    assert all(len(r["fingerprint"]) == 64 for r in rows)
    assert hashlib.sha256(source.read_bytes()).hexdigest() == before
    with pytest.raises(ValueError):
        pilot.inventory(source, ids=[999])
    with pytest.raises(ValueError):
        pilot.inventory(source, limit=101)
    assert pilot.inventory(source, ids=[999], strict_ids=False) == []


def test_resume_reuses_exact_evidence_and_review_checks_integrity(source, tmp_path, monkeypatch):
    calls = fake_browser(monkeypatch)
    root = tmp_path / "captures"
    first = pilot.capture(source, root, limit=3, flyers=3)
    assert first["status"] == "done"
    directory = root / first["id"]
    original = directory.joinpath(first["items"][0]["screenshot"]).read_bytes()
    resumed = pilot.capture(source, root, identifier=first["id"])
    assert len(calls) == 1
    assert resumed["counts"] == {"captured": 3}
    item = resumed["items"][0]
    decision = pilot.review(root, first["id"], item["item_id"], "accepted", "Correct offer, readable text.")
    assert decision["sha256"] == item["sha256"]
    directory.joinpath(item["screenshot"]).write_bytes(b"changed")
    with pytest.raises(ValueError, match="intact"):
        pilot.review(root, first["id"], item["item_id"], "accepted", "Cannot accept changed bytes")
    repaired = pilot.capture(source, root, identifier=first["id"])
    assert len(calls) == 2
    assert "review" not in repaired["items"][0]
    assert directory.joinpath(item["screenshot"]).read_bytes() == original


@pytest.mark.parametrize(
    "change", ["UPDATE items SET name='Changed' WHERE id=11", "DELETE FROM items WHERE id=11"]
)
def test_changed_or_deleted_source_is_not_resumed_as_current(source, tmp_path, monkeypatch, change):
    calls = fake_browser(monkeypatch)
    root = tmp_path / "captures"
    first = pilot.capture(source, root, limit=1, ids=[11])
    with sqlite3.connect(source) as db:
        db.execute(change)
    resumed = pilot.capture(source, root, identifier=first["id"])
    assert resumed["status"] == "partial"
    assert resumed["items"][0]["code"] == "source_changed"
    assert len(calls) == 1


def test_single_flight_report_escaping_and_safe_run_paths(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    with sqlite3.connect(source) as db:
        db.execute("UPDATE items SET name=? WHERE id=11", ("<script>alert('x')</script>",))
    root = tmp_path / "captures"
    result = pilot.capture(source, root, limit=1, ids=[11])
    directory = root / result["id"]
    report = directory.joinpath("review.html").read_text()
    assert "<script>alert" not in report
    assert "&lt;script&gt;" in report
    with lock(directory / "worker.lock"):
        with pytest.raises(BlockingIOError):
            pilot.capture(source, root, identifier=result["id"])
    with pytest.raises(ValueError):
        pilot.run_dir(root, "../outside")
    image = result["items"][0]
    image["screenshot"] = "../image.png"
    assert not pilot.image_valid(directory, image)


def test_failed_worker_and_cancellation_preserve_resumable_work(source, tmp_path, monkeypatch):
    class Failed:
        stdin = io.StringIO()
        stdout = []

        def __init__(self, *args, **kwargs):
            self.stdin = io.StringIO()

        def wait(self, timeout=None):
            return 1

        def poll(self):
            return 1

    monkeypatch.setattr(pilot.subprocess, "Popen", Failed)
    root = tmp_path / "captures"
    result = pilot.capture(source, root, limit=1)
    assert result["status"] == "failed"
    assert result["items"][0]["status"] == "pending"
    calls = fake_browser(monkeypatch)
    resumed = pilot.capture(source, root, identifier=result["id"])
    assert resumed["status"] == "done" and len(calls) == 1

    def interrupt(*args, **kwargs):
        raise KeyboardInterrupt

    monkeypatch.setattr(pilot.subprocess, "Popen", interrupt)
    cancelled = pilot.capture(source, root, limit=1)
    assert cancelled["status"] == "cancelled"
    assert cancelled["items"][0]["status"] == "pending"


def test_secondary_capture_integrity_and_review_binding(source, tmp_path, monkeypatch):
    fake_browser(monkeypatch)
    root = tmp_path / "captures"
    result = pilot.capture(source, root, limit=1)
    directory = root / result["id"]
    item = result["items"][0]
    secondary = directory / (item["key"] + "-1.png")
    secondary.write_bytes(b"terms capture")
    item["screenshots"] = [
        {"screenshot": item["screenshot"], "sha256": item["sha256"]},
        {"screenshot": secondary.name, "sha256": hashlib.sha256(secondary.read_bytes()).hexdigest()},
    ]
    pilot.save(directory, result)
    review = pilot.review(root, result["id"], item["item_id"], "accepted", "Reviewed both source positions")
    assert review["screenshots_hash"]
    secondary.write_bytes(b"changed terms")
    assert not pilot.image_valid(directory, item)
    with pytest.raises(ValueError, match="intact"):
        pilot.review(root, result["id"], item["item_id"], "accepted", "Cannot review changed terms")
