"""Offline native-package contracts and CPU/error portability checks."""

import ctypes
import errno
import hashlib
import io
import os
import sys
import tarfile
from types import SimpleNamespace
import zipfile

import pytest

from grocery_pipeline.common import db, process
from grocery_pipeline.enrichment import runtime, extract, control


@pytest.fixture(autouse=True)
def isolated_runtime_settings(monkeypatch):
    monkeypatch.delenv("ENRICHMENT_LLAMA_SERVER", raising=False)
    monkeypatch.delenv("ENRICHMENT_INFERENCE_SECONDS", raising=False)


def downloads(monkeypatch, assets, payloads):
    seen = []

    class Response:
        def __init__(self, url):
            self.url = url

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def raise_for_status(self):
            pass

        def iter_content(self, size):
            return iter([payloads[self.url]])

    def get(url, **kwargs):
        seen.append(url)
        return Response(url)

    monkeypatch.setattr(runtime, "assets_for", lambda profile: assets)
    monkeypatch.setattr(runtime.requests, "get", get)
    return seen


def asset(name, value):
    return (name, "https://example.invalid/" + name, hashlib.sha256(value).hexdigest(), len(value))


@pytest.mark.parametrize(
    "system,machine,suffix",
    [
        ("Darwin", "arm64", "macos-arm64.tar.gz"),
        ("Darwin", "x86_64", "macos-x64.tar.gz"),
        ("Linux", "x86_64", "ubuntu-x64.tar.gz"),
        ("Linux", "aarch64", "ubuntu-arm64.tar.gz"),
        ("Windows", "AMD64", "win-cpu-x64.zip"),
        ("Windows", "ARM64", "win-cpu-arm64.zip"),
    ],
)
def test_native_setup_discovers_binary_layout_and_preserves_cpu_flags(
    tmp_path, monkeypatch, system, machine, suffix
):
    monkeypatch.setattr(runtime.platform, "system", lambda: system)
    monkeypatch.setattr(runtime.platform, "machine", lambda: machine)
    assert runtime.assets_for()[0][0].endswith(suffix)
    binary = b"fixture binary"
    packed = io.BytesIO()
    name = "nested/llama-server.exe" if system == "Windows" else "release/bin/llama-server"
    if system == "Windows":
        with zipfile.ZipFile(packed, "w") as archive:
            archive.writestr(name, binary)
    else:
        with tarfile.open(fileobj=packed, mode="w:gz") as archive:
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(binary), 0o755
            archive.addfile(info, io.BytesIO(binary))
    values = [
        ("package." + ("zip" if system == "Windows" else "tar.gz"), packed.getvalue()),
        (runtime.MODEL, b"model"),
        (runtime.PROJECTOR, b"projector"),
        ("tessdata/eng.traineddata", b"eng"),
        ("tessdata/fra.traineddata", b"fra"),
    ]
    assets = [asset(n, v) for n, v in values]
    payloads = {a[1]: v for a, (_, v) in zip(assets, values)}
    downloads(monkeypatch, assets, payloads)
    monkeypatch.setattr(
        runtime.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(returncode=0, stdout="version: 12359", stderr=""),
    )
    result = runtime.setup(tmp_path)
    assert result["platform"] == list(runtime.platform_key())
    installed = runtime.verified_binary(tmp_path)
    assert installed.read_bytes() == binary
    command = runtime.cpu_command(tmp_path, 1234, "private", text_only=True)
    assert command[0] == str(installed) and "--no-mmproj" in command
    assert command[command.index("--device") + 1] == "none"
    assert command[command.index("--gpu-layers") + 1] == "0"
    assert "--no-op-offload" in command


@pytest.mark.parametrize("name", ["../outside", "/outside", "C:/outside", "..\\outside", "a/../../outside"])
def test_zip_escape_is_rejected(tmp_path, monkeypatch, name):
    archive = tmp_path / "bad.zip"
    with zipfile.ZipFile(archive, "w") as output:
        output.writestr(name, b"bad")
    with pytest.raises(ValueError, match="Unsafe"):
        runtime.extract_package(archive, tmp_path / "unpacked")
    assert not (tmp_path / "outside").exists()


def test_external_cpu_runtime_supports_other_architectures_without_a_mac_download(tmp_path, monkeypatch):
    monkeypatch.setattr(runtime.platform, "system", lambda: "Linux")
    monkeypatch.setattr(runtime.platform, "machine", lambda: "riscv64")
    binary = tmp_path / "custom-server"
    binary.write_bytes(b"external")
    monkeypatch.setenv("ENRICHMENT_LLAMA_SERVER", str(binary))
    assets = [
        runtime.ASSETS[0],
        *[
            asset(n, b"data")
            for n in [
                runtime.MODEL,
                runtime.PROJECTOR,
                "tessdata/eng.traineddata",
                "tessdata/fra.traineddata",
            ]
        ],
    ]
    seen = downloads(monkeypatch, assets, {a[1]: b"data" for a in assets[1:]})
    monkeypatch.setattr(
        runtime.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout="b12359", stderr="")
    )
    result = runtime.setup(tmp_path / "installed")
    assert len(seen) == 4 and not any("macos" in url for url in seen)
    assert runtime.verified_binary(tmp_path / "installed") == binary
    assert result["external_binary"] == str(binary)


def test_runtime_manifest_cannot_escape_installation_and_platform_must_match(tmp_path, monkeypatch):
    db.atomic_json(tmp_path / "verified-runtime.json", {"binary": "../outside"})
    with pytest.raises(ValueError, match="path"):
        runtime.runtime_binary(tmp_path)
    db.atomic_json(tmp_path / "verified-runtime.json", {"platform": ["Other", "x64"]})
    with pytest.raises(ValueError, match="another platform"):
        runtime.verified_binary(tmp_path)


def test_unsupported_bundled_platform_fails_before_downloading(tmp_path, monkeypatch):
    monkeypatch.setattr(runtime.platform, "system", lambda: "OtherOS")
    monkeypatch.setattr(runtime.platform, "machine", lambda: "unknown")
    monkeypatch.setattr(runtime.requests, "get", lambda *a, **k: pytest.fail("Wrong-platform download"))
    with pytest.raises(ValueError, match="ENRICHMENT_LLAMA_SERVER"):
        runtime.setup(tmp_path / "runtime")
    assert not (tmp_path / "runtime").exists()


@pytest.mark.parametrize(
    "text,expected",
    [
        ("load_tensors: CPU_Mapped model buffer size = 48 MiB", True),
        ("load_tensors: CUDA0 model buffer size = 48 MiB", False),
        ("CPU model buffer size = 12 MiB\nMetal model buffer size = 48 MiB", False),
        ("layer 0 assigned to device CPU\nlayer 1 assigned to device CUDA0", False),
        ("", False),
    ],
)
def test_cpu_verification_requires_actual_placement_evidence(text, expected):
    assert runtime.cpu_placement(text, True) is expected
    assert not runtime.cpu_placement(text, False)


def test_cpu_time_budget_is_configurable_without_changing_evidence(monkeypatch):
    calls = []
    monkeypatch.setattr(
        extract, "vision", lambda files, server, timeout, **k: calls.append((timeout, k)) or {}
    )
    extract.text_extract("Carrots 1 kg $2", None)
    monkeypatch.setenv("ENRICHMENT_INFERENCE_SECONDS", "300")
    extract.text_extract("Carrots 1 kg $2", None)
    extract.text_extract("Carrots 1 kg $2", None, 60)
    assert [c[0] for c in calls] == [180, 300, 60]
    assert all(c[1]["ocr_text"] == "Carrots 1 kg $2" for c in calls)
    monkeypatch.setenv("ENRICHMENT_INFERENCE_SECONDS", "9000")
    with pytest.raises(ValueError):
        extract.text_extract("Carrots", None)


def test_model_body_timeout_is_normalized_for_owned_server_recovery():
    import requests
    from urllib3.exceptions import ReadTimeoutError

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def raise_for_status(self):
            pass

        def iter_content(self, size):
            raise requests.ConnectionError(ReadTimeoutError(None, "/local", "timed out"))

    session = SimpleNamespace(post=lambda *a, **k: Response())
    with pytest.raises(requests.ReadTimeout, match="Local model response timed out"):
        extract.text_extract("Carrots 1 kg $2", (session, "http://127.0.0.1", {}))


def test_windows_lock_contention_unlock_and_retry(tmp_path, monkeypatch):
    calls = []
    remaining = [1]

    def locking(fd, mode, size):
        calls.append((mode, size, os.lseek(fd, 0, 1)))
        if mode == 1 and remaining[0]:
            remaining[0] -= 1
            raise OSError(errno.EACCES, "locked")

    monkeypatch.setattr(db, "os", SimpleNamespace(name="nt"))
    monkeypatch.setitem(sys.modules, "msvcrt", SimpleNamespace(LK_NBLCK=1, LK_UNLCK=0, locking=locking))
    with pytest.raises(BlockingIOError):
        with db.lock(tmp_path / "native.lock", blocking=False):
            pytest.fail("Entered a held lock")
    remaining[0] = 1
    with pytest.raises(RuntimeError, match="body"):
        with db.lock(tmp_path / "native.lock"):
            raise RuntimeError("body")
    assert calls[-1] == (0, 1, 0)
    assert (tmp_path / "native.lock").read_bytes() == b"\0"


@pytest.mark.parametrize("exit_code,alive", [(259, True), (0, False)])
def test_windows_liveness_uses_query_handle_not_process_signals(monkeypatch, exit_code, alive):
    closed = []

    class Function:
        def __init__(self, fn):
            self.fn = fn

        def __call__(self, *args):
            return self.fn(*args)

    def status(handle, code):
        code._obj.value = exit_code
        return 1

    kernel = SimpleNamespace(
        OpenProcess=Function(lambda *a: 42),
        GetExitCodeProcess=Function(status),
        CloseHandle=Function(closed.append),
    )
    monkeypatch.setattr(ctypes, "WinDLL", lambda *a, **k: kernel, raising=False)
    monkeypatch.setattr(process, "os", SimpleNamespace(name="nt"))
    assert process.alive(123) is alive
    assert closed == [42]


def test_windows_cancellation_targets_only_the_owned_process_tree(monkeypatch):
    calls = []
    monkeypatch.setattr(control, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(
        control.subprocess, "run", lambda args, **k: calls.append(args) or SimpleNamespace(returncode=0)
    )
    control.terminate_owned(SimpleNamespace(pid=123, poll=lambda: None))
    assert calls == [["taskkill", "/PID", "123", "/T", "/F"]]


def test_model_memory_budget_is_bounded_and_auto_uses_small_model(tmp_path, monkeypatch):
    from grocery_pipeline.enrichment.weekly import text_model

    monkeypatch.delenv("ENRICHMENT_MEMORY_MB", raising=False)
    monkeypatch.delenv("ENRICHMENT_TEXT_MODEL", raising=False)
    assert runtime.memory_budget() == 2 * 1024**3
    (tmp_path / runtime.QWEN_ASSETS[0][0]).touch()
    assert text_model(tmp_path) == "smol500m"
    monkeypatch.setenv("ENRICHMENT_TEXT_MODEL", "qwen2b")
    assert text_model(tmp_path) == "qwen2b"
    monkeypatch.setenv("ENRICHMENT_MEMORY_MB", "4096")
    assert runtime.memory_budget() == 4 * 1024**3
    for invalid in ["1024", "4097", "NaN"]:
        monkeypatch.setenv("ENRICHMENT_MEMORY_MB", invalid)
        with pytest.raises(ValueError):
            runtime.memory_budget()


@pytest.mark.parametrize(
    "outcome", ["success", "failure", "startup_limit", "inference_limit", "unavailable", "cancel"]
)
def test_server_lifecycle_reaps_owned_process_and_enforces_memory(tmp_path, monkeypatch, outcome):
    import threading
    import time
    import requests
    from grocery_pipeline.enrichment.errors import FatalAnalysisError

    children = []
    exceeded = threading.Event()
    cancelled = threading.Event()
    original = runtime.popen_owned

    def spawn(*args, **kwargs):
        child = original(*args, **kwargs)
        children.append(child)
        return child

    class Session:
        trust_env = True
        headers = {}

        def get(self, *args, **kwargs):
            time.sleep(0.2)
            return SimpleNamespace(status_code=200)

        def post(self, *args, **kwargs):
            exceeded.set()
            children[0].wait(timeout=3)
            raise requests.ConnectionError("Server closed its connection")

        def close(self):
            pass

    monkeypatch.setattr(runtime, "verified_binary", lambda root: None)
    monkeypatch.setattr(runtime, "sha256", lambda file: runtime.ASSETS[1][2])
    monkeypatch.setattr(runtime, "popen_owned", spawn)
    monkeypatch.setattr(runtime.requests, "Session", Session)
    monkeypatch.setattr(
        runtime,
        "cpu_command",
        lambda *a, **k: [
            sys.executable,
            "-u",
            "-c",
            "import time; print('CPU_Mapped model buffer size = 48 MiB'); time.sleep(30)",
        ],
    )
    monkeypatch.setattr(
        runtime,
        "process_rss",
        lambda pid: (
            None
            if outcome == "unavailable"
            else runtime.memory_budget()
            if exceeded.is_set() or outcome == "startup_limit"
            else 1024**2
        ),
    )
    expected = (
        FatalAnalysisError
        if "limit" in outcome or outcome == "unavailable"
        else control.Cancelled
        if outcome == "cancel"
        else ValueError
        if outcome == "failure"
        else None
    )

    def run():
        with control.Cancellation(cancelled.is_set):
            with runtime.vision_server(tmp_path, text_only=True) as server:
                assert server[2]["memory_budget_bytes"] == 2 * 1024**3
                if outcome == "inference_limit":
                    extract.text_extract("Carrots 1 kg $2", server)
                elif outcome == "cancel":
                    cancelled.set()
                    control.check_cancelled()
                elif outcome == "failure":
                    raise ValueError("invalid response")

    if expected:
        with pytest.raises(expected) as error:
            run()
        if "limit" in outcome:
            assert error.value.code == "analysis_memory_limit"
        elif outcome == "unavailable":
            assert error.value.code == "analysis_memory_unavailable"
    else:
        run()
    assert len(children) == 1 and children[0].poll() is not None
    # The server lock must be reusable after every exit path.
    with db.lock(tmp_path / "server.lock", blocking=False):
        pass
