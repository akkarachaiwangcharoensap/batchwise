from contextlib import contextmanager
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from grocery_pipeline.common.db import digest
from grocery_pipeline.enrichment import capture as cap
from grocery_pipeline.enrichment import extract as ext
from grocery_pipeline.enrichment import runtime
from tests.test_enrichment_capture import source as source, fake_browser


FIELDS = {
    "product": "Apples",
    "category": "produce",
    "quantity_text": "1 kg",
    "price_text": "$2.00",
    "conditions": [],
}


@pytest.fixture
def evidence(source, tmp_path, monkeypatch):
    root = tmp_path / "captures"
    with monkeypatch.context() as temporary:
        fake_browser(temporary)
        run = cap.capture(source, root, limit=3)
    return root, run


def fake_vision(monkeypatch, predict=None):
    calls = {"started": 0, "stopped": 0, "inferred": 0}

    @contextmanager
    def server(*_args):
        calls["started"] += 1
        try:
            yield None, None, {"backend": "cpu", "peak_sampled_rss_bytes": 123}
        finally:
            calls["stopped"] += 1

    def infer(*_args):
        calls["inferred"] += 1
        return predict() if predict else {"status": "extracted", "fields": dict(FIELDS)}

    monkeypatch.setattr(ext, "vision_server", server)
    monkeypatch.setattr(ext, "vision", infer)
    monkeypatch.setattr(ext, "package_version", lambda _name: "fixture")
    return calls


def test_strict_schema_and_suspicious_units_are_separate():
    assert ext.validate(dict(FIELDS)) == FIELDS
    for changes in [
        {"category": "Grocery"},
        {"quantity_text": 1},
        {"conditions": "none"},
        {"product": ""},
        {"price_text": "x" * 301},
        {"conditions": [1]},
    ]:
        with pytest.raises(ValueError):
            ext.validate({**FIELDS, **changes})
    with pytest.raises(ValueError):
        ext.validate({**FIELDS, "reference_id": "invented"})
    assert ext.warnings({**FIELDS, "quantity_text": "4.50", "conditions": ["Limit 2", "Limit 2"]})
    assert ext.warnings(FIELDS) == []
    assert ext.warnings(FIELDS, {"evidence": {"prePriceText": "Member Price"}}) == []
    assert ext.warnings(FIELDS, {"evidence": {"text": "Limit 2 packages"}}) == []
    assert ext.metrics([])["independent_accuracy"] is None
    assert ext.metrics([])["reference_precision"] is None


def test_cache_prevents_inference_and_never_applies_numbers(evidence, tmp_path, monkeypatch):
    root, run = evidence
    calls = fake_vision(monkeypatch)
    first = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert first["status"] == "done" and first["inference_calls"] == 3
    second = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert second["cache_hits"] == 3 and second["inference_calls"] == 0
    assert calls == {"started": 1, "stopped": 1, "inferred": 3}
    assert all(r["numeric_eligible"] is False and r["review_required"] for r in second["items"])
    assert second["metrics"]["automatic_population_allowed"] is False
    assert second["metrics"]["independent_accuracy"] is None
    monkeypatch.setattr(ext, "PROMPT", ext.PROMPT + " Version changed.")
    changed = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert changed["inference_calls"] == 3


def test_rejected_unreviewed_and_tampered_captures_cannot_slip_through(evidence, tmp_path, monkeypatch):
    root, run = evidence
    fake_vision(monkeypatch)
    with pytest.raises(ValueError, match="reviewed"):
        ext.evaluate(root, run["id"], tmp_path, engine="vision")
    directory = root / run["id"]
    cap.review(root, run["id"], run["items"][0]["item_id"], "rejected", "Clipped terms")
    (directory / run["items"][1]["screenshot"]).write_bytes(b"tampered")
    result = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert result["selected_capture_count"] == 2
    assert result["metrics"]["counts"] == {"extracted": 1, "invalid_evidence": 1}
    assert result["inference_calls"] == 1


def test_cached_output_corruption_is_recomputed(evidence, tmp_path, monkeypatch):
    root, run = evidence
    calls = fake_vision(monkeypatch)
    result = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    folder = Path(result["report_file"]).parent
    cached = next(p for p in folder.glob("*.json") if p.name != "report.json")
    data = json.loads(cached.read_text())
    data["fields"]["quantity_text"] = "invented"
    cached.write_text(json.dumps(data))
    repaired = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert repaired["inference_calls"] == 1 and repaired["cache_hits"] == 2
    assert calls["inferred"] == 4


def test_failure_and_cancellation_close_owned_runtime_and_preserve_denominators(
    evidence, tmp_path, monkeypatch
):
    root, run = evidence

    def timeout():
        raise TimeoutError("fixture timeout")

    calls = fake_vision(monkeypatch, timeout)
    failed = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert failed["status"] == "partial"
    assert failed["metrics"]["counts"] == {"deferred": 2, "failed": 1}
    assert calls["stopped"] == 1 and calls["inferred"] == 1

    def interrupt():
        raise KeyboardInterrupt

    calls = fake_vision(monkeypatch, interrupt)
    cancelled = ext.evaluate(root, run["id"], tmp_path, engine="vision", include_unreviewed=True)
    assert cancelled["status"] == "cancelled"
    assert cancelled["metrics"]["counts"] == {"deferred": 3}
    assert calls["stopped"] == 1


def test_runtime_flags_keep_language_and_projector_on_cpu():
    command = runtime.cpu_command(Path("/runtime"), 1234, "ephemeral-secret", 2)
    assert command[command.index("--device") + 1] == "none"
    assert command[command.index("--gpu-layers") + 1] == "0"
    assert "--no-mmproj-offload" in command and "--no-op-offload" in command
    assert command[command.index("--host") + 1] == "127.0.0.1"
    assert "--api-key" in command
    assert "Qwen3" in " ".join(runtime.cpu_command(Path("/runtime"), 1234, "secret", profile="qwen2b"))
    with pytest.raises(ValueError):
        runtime.cpu_command(Path("/runtime"), 1234, "secret", threads=999)


def test_download_mismatch_preserves_previous_asset(tmp_path, monkeypatch):
    monkeypatch.setattr(runtime.platform, "system", lambda: "Darwin")
    monkeypatch.setattr(runtime.platform, "machine", lambda: "arm64")
    expected = [("archive.tar.gz", "https://example.invalid/file", "0" * 64, 3)]
    monkeypatch.setattr(runtime, "assets_for", lambda _profile: expected)
    previous = tmp_path / "archive.tar.gz"
    previous.write_bytes(b"previous")

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            pass

        def raise_for_status(self):
            pass

        def iter_content(self, _size):
            return iter([b"bad"])

    monkeypatch.setattr(runtime.requests, "get", lambda *_args, **_kwargs: Response())
    with pytest.raises(ValueError, match="checksum"):
        runtime.setup(tmp_path)
    assert previous.read_bytes() == b"previous"
    assert not list(tmp_path.glob("*.part"))


def test_cache_payload_hash_and_no_false_accuracy(tmp_path):
    p = tmp_path / "cache.json"
    payload = {"input_hash": "key", "status": "extracted", "fields": FIELDS}
    p.write_text(json.dumps({**payload, "payload_sha256": digest(payload)}))
    assert ext.cached_record(p, "key")["fields"] == FIELDS
    assert ext.cached_record(p, "other") is None
    p.write_text("not json")
    assert ext.cached_record(p, "key") is None
    assert ext.agreement(FIELDS, {"name": "Apples", "evidence": {"text": "Apples $2.00 1 kg"}})[
        "quantity_appears_in_source_text"
    ]
    assert (
        ext.metrics([{"status": "extracted", "seconds": 2}, {"status": "failed", "seconds": 4}])[
            "median_seconds"
        ]
        == 3
    )


def test_ocr_reads_every_scroll_image_with_bounded_cpu_threads(tmp_path, monkeypatch):
    calls = []

    def execute(command, **kwargs):
        calls.append((command, kwargs))
        return SimpleNamespace(returncode=0, stdout="Apples 1 kg\nMember price limit 2\n")

    monkeypatch.setattr(ext.subprocess, "run", execute)
    result = ext.ocr([tmp_path / "first.png", tmp_path / "terms.png"], tmp_path, 30, 3)
    assert len(result["pages"]) == 2 and result["quantity_candidates"] == ["1 kg"]
    assert len(calls) == 2 and all(call[1]["env"]["OMP_THREAD_LIMIT"] == "3" for call in calls)
    assert all(call[0][call[0].index("-l") + 1] == "eng+fra" for call in calls)


def test_ocr_cache_is_independent_of_vision_prompt_model_and_resize(evidence, tmp_path, monkeypatch):
    root, run = evidence
    (tmp_path / "tessdata").mkdir()
    for name, *_ in runtime.ASSETS[3:]:
        (tmp_path / name).touch()
    monkeypatch.setattr(ext.shutil, "which", lambda _: "fixture-tesseract")
    monkeypatch.setattr(ext.subprocess, "check_output", lambda *_args, **_kwargs: "tesseract fixture\n")
    monkeypatch.setattr(
        ext, "sha256", lambda file: next(a[2] for a in runtime.ASSETS if Path(a[0]).name == file.name)
    )
    calls = []

    def recognize(*args):
        calls.append(args)
        return {"text": "Apples 1 kg", "quantity_candidates": ["1 kg"], "conditional_terms": []}

    monkeypatch.setattr(ext, "ocr", recognize)
    first = ext.evaluate(root, run["id"], tmp_path, engine="ocr", include_unreviewed=True)
    assert first["inference_calls"] == 3
    monkeypatch.setattr(ext, "PROMPT", ext.PROMPT + "changed vision prompt")
    cached = ext.evaluate(
        root, run["id"], tmp_path, engine="ocr", include_unreviewed=True, profile="qwen2b", image_edge=768
    )
    assert cached["inference_calls"] == 0 and cached["cache_hits"] == 3 and len(calls) == 3
    assert cached["settings"]["model"] is None
    assert cached["settings"]["preprocessing"] == "original-png-v1"


def test_purchase_terms_do_not_create_evidence_warnings():
    fields = {**FIELDS, "conditions": ["Valid Nov 12, 2026", "Buy 6", "Buy 6"]}
    item = {"name": fields["product"], "price": 2}
    fields.update(price_text="$2", quantity_text="1 kg")
    assert ext.validate_evidence(fields, f"{fields['product']} 1 kg $2", item) == []
