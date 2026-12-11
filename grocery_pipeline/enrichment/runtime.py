"""Pinned optional runtime assets and a job-owned CPU-only vision server."""

from __future__ import annotations

from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import platform
import re
import secrets
import socket
import subprocess
import tarfile
import threading
import time
import uuid
import zipfile

import requests

from grocery_pipeline.common.db import atomic_json, lock, read_json
from grocery_pipeline.enrichment.control import (
    popen_owned,
    untrack,
    check_cancelled,
    close_owned,
    terminate_owned,
)
from grocery_pipeline.common.config import number
from grocery_pipeline.enrichment.errors import FatalAnalysisError

MODEL = "SmolVLM-500M-Instruct-Q8_0.gguf"
PROJECTOR = "mmproj-SmolVLM-500M-Instruct-Q8_0.gguf"
REVISION = "72e986006ef53e37cdd3f6d4241c90b0f01df376"
TESS_REVISION = "87416418657359cb625c412a48b6e1d6d41c29bd"
ASSETS = [
    (
        "llama-b12359-bin-macos-arm64.tar.gz",
        "https://github.com/ggml-org/llama.cpp/releases/download/b12359/llama-b12359-bin-macos-arm64.tar.gz",
        "82b00abc740160e1b9980e6cc79c117345fa34af058c80e6c0a69aa8ddccde75",
        16907811,
    ),
    (
        MODEL,
        f"https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/{REVISION}/{MODEL}",
        "9d4612de6a42214499e301494a3ecc2be0abdd9de44e663bda63f1152fad1bf4",
        436806912,
    ),
    (
        PROJECTOR,
        f"https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/{REVISION}/{PROJECTOR}",
        "d1eb8b6b23979205fdf63703ed10f788131a3f812c7b1f72e0119d5d81295150",
        108783360,
    ),
    (
        "tessdata/eng.traineddata",
        f"https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/{TESS_REVISION}/eng.traineddata",
        "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
        4113088,
    ),
    (
        "tessdata/fra.traineddata",
        f"https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/{TESS_REVISION}/fra.traineddata",
        "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca",
        1130365,
    ),
]

# Official b12359 release metadata, including SHA-256 digests, verified via GitHub's API.
RUNTIME_PACKAGES = {
    ("Darwin", "arm64"): ASSETS[0],
}
for _system, _arch, _name, _checksum, _size in [
    (
        "Darwin",
        "x64",
        "macos-x64.tar.gz",
        "25320d529077ef5a3d16e7b5da26438f221d88c8c0930a32b0c79457f5eede56",
        12661621,
    ),
    (
        "Linux",
        "x64",
        "ubuntu-x64.tar.gz",
        "0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e",
        23311084,
    ),
    (
        "Linux",
        "arm64",
        "ubuntu-arm64.tar.gz",
        "dc7aa17a67884619b7223870aca9fd6addbc01717713b04a714add1c31137359",
        18949862,
    ),
    (
        "Windows",
        "x64",
        "win-cpu-x64.zip",
        "837c1655e87df3b66989f4be33a792a1399c785bf259038dc75c900096683e69",
        25097509,
    ),
    (
        "Windows",
        "arm64",
        "win-cpu-arm64.zip",
        "d27564c754478d2832789dfcebfc5ace018e36a224c41d810b7cbc1ba8243ec0",
        13455326,
    ),
]:
    _filename = "llama-b12359-bin-" + _name
    RUNTIME_PACKAGES[(_system, _arch)] = (
        _filename,
        "https://github.com/ggml-org/llama.cpp/releases/download/b12359/" + _filename,
        _checksum,
        _size,
    )


def platform_key() -> tuple[str, str]:
    arch = platform.machine().lower()
    return platform.system(), {"aarch64": "arm64", "amd64": "x64", "x86_64": "x64"}.get(arch, arch)


def runtime_binary(root: Path) -> Path:
    verified = read_json(root / "verified-runtime.json", {})
    configured = os.environ.get("ENRICHMENT_LLAMA_SERVER") or verified.get("external_binary")
    if configured:
        return Path(configured).expanduser().resolve()
    if verified.get("binary"):
        binary = (root / verified["binary"]).resolve()
        if not binary.is_relative_to(root.resolve()):
            raise ValueError("Invalid installed CPU runtime path; run enrichment setup.")
        return binary
    # Preserve the original Apple Silicon installation and its saved-run identity.
    return root / "llama-b12359/llama-b12359/llama-server"


def verified_binary(root: Path) -> Path:
    verified = read_json(root / "verified-runtime.json", {})
    binary = runtime_binary(root)
    if verified.get("platform") and verified["platform"] != list(platform_key()):
        raise ValueError("CPU runtime belongs to another platform; run npm run enrichment:setup here.")
    if not verified or not binary.is_file() or sha256(binary) != verified.get("binary_sha256"):
        raise ValueError("Run npm run enrichment:setup to install/verify the local CPU runtime.")
    return binary


def extract_package(archive: Path, destination: Path) -> Path:
    destination.mkdir(parents=True, exist_ok=True)
    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as source:
            for entry in source.infolist():
                # Zip paths can use Windows drive/UNC syntax, even on a Unix host.
                parts = entry.filename.replace("\\", "/").split("/")
                if any(p in {"..", ""} or ":" in p for p in parts[:-1]) or parts[0].startswith(":"):
                    raise ValueError("Unsafe runtime archive path.")
                if (
                    entry.filename.startswith(("/", "\\"))
                    or ":" in parts[-1]
                    or (entry.external_attr >> 16) & 0o170000 == 0o120000
                ):
                    raise ValueError("Unsafe runtime archive entry.")
                if not (destination / entry.filename).resolve().is_relative_to(destination.resolve()):
                    raise ValueError("Unsafe runtime archive path.")
            source.extractall(destination)
    else:
        with tarfile.open(archive) as source:
            if not hasattr(tarfile, "data_filter"):
                raise ValueError("Runtime extraction needs Python 3.12+ with tarfile's data filter.")
            source.extractall(destination, filter="data")
    names = {"llama-server.exe"} if platform.system() == "Windows" else {"llama-server"}
    binaries = [p for p in destination.rglob("*") if p.name in names and p.is_file() and not p.is_symlink()]
    if len(binaries) != 1:
        raise ValueError("Runtime archive must contain one llama-server executable.")
    return binaries[0]


def verify_version(binary: Path) -> None:
    result = subprocess.run([str(binary), "--version"], capture_output=True, text=True, timeout=15)
    if result.returncode or not re.search(r"\bb?12359\b", result.stdout + result.stderr):
        raise ValueError("Use a working llama.cpp b12359 server binary, then rerun enrichment setup.")


def cpu_placement(text: str, text_only: bool) -> bool:
    placements = [line for line in text.splitlines() if "assigned to device " in line]
    buffers = [line for line in text.splitlines() if "model buffer size" in line]
    verified = (
        all("assigned to device CPU" in line for line in placements)
        if placements
        else bool(buffers) and all("CPU" in line for line in buffers)
    )
    return verified and (text_only or "mtmd_backends: using CPU backend" in text)


QWEN_REVISION = "ea6a11058182570be6436b9a2e4ee7f7b49f908d"
QWEN_ASSETS = [
    (
        "Qwen3-VL-2B-Instruct-Q8_0.gguf",
        f"https://huggingface.co/ggml-org/Qwen3-VL-2B-Instruct-GGUF/resolve/{QWEN_REVISION}/Qwen3-VL-2B-Instruct-Q8_0.gguf",
        "b7802e29f71a9e5b5e3f83f613df898a2204342dcea71a231ea501d481813c39",
        1834427296,
    ),
    (
        "mmproj-Qwen3-VL-2B-Instruct-Q8_0.gguf",
        f"https://huggingface.co/ggml-org/Qwen3-VL-2B-Instruct-GGUF/resolve/{QWEN_REVISION}/mmproj-Qwen3-VL-2B-Instruct-Q8_0.gguf",
        "69066c8f279ec85ff48ab4059f6ebba0d2932ca57667f2bbdac7d9805bca9e7b",
        445053056,
    ),
]


def assets_for(profile: str = "smol500m") -> list:
    if profile not in {"smol500m", "qwen2b"}:
        raise ValueError("Use smol500m or qwen2b.")
    binary = RUNTIME_PACKAGES.get(platform_key(), ASSETS[0])
    return [binary, *(ASSETS[1:3] if profile == "smol500m" else QWEN_ASSETS), *ASSETS[3:]]


def sha256(file: Path) -> str:
    value = hashlib.sha256()
    with file.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def process_rss(pid: int) -> int | None:
    try:
        import psutil
    except ImportError:
        return None
    try:
        return psutil.Process(pid).memory_info().rss
    except (psutil.Error, OSError):
        return None


def memory_budget() -> int:
    return int(number("ENRICHMENT_MEMORY_MB", 2048, 2048, 4096)) * 1024 * 1024


def check_memory(metrics):
    check_cancelled()
    if metrics.get("memory_sampling_unavailable"):
        raise FatalAnalysisError("analysis_memory_unavailable")
    if metrics.get("memory_limit_exceeded"):
        raise FatalAnalysisError("analysis_memory_limit")


def setup(root: Path, progress=print, profile: str = "smol500m", ocr_only: bool = False) -> dict:
    external = os.environ.get("ENRICHMENT_LLAMA_SERVER")
    if not ocr_only and not external and platform_key() not in RUNTIME_PACKAGES:
        raise ValueError(
            "No bundled CPU runtime for this platform. Set ENRICHMENT_LLAMA_SERVER to a local llama.cpp b12359 server, then rerun setup."
        )
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    root.chmod(0o700)
    with lock(root / "setup.lock", blocking=False), lock(root / "server.lock", blocking=False):
        assets = ASSETS[3:] if ocr_only else assets_for(profile)
        if external and not ocr_only:
            verify_version(Path(external).expanduser().resolve())
            assets = assets[1:]
        for name, url, checksum, size in assets:
            target = root / name
            if target.is_file() and target.stat().st_size == size and sha256(target) == checksum:
                progress(f"Verified cached asset: {name}")
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix(".part")
            progress(f"Downloading: {name}")
            try:
                count = 0
                reported = 0
                with requests.get(url, stream=True, timeout=(15, 60)) as response:
                    response.raise_for_status()
                    with temp.open("wb") as out:
                        for block in response.iter_content(1024 * 1024):
                            count += len(block)
                            if count > size:
                                raise ValueError(f"Unexpected asset size: {name}")
                            out.write(block)
                            if count - reported >= 32 * 1024 * 1024:
                                progress(f"Downloading {name}: {count:,}/{size:,} bytes")
                                reported = count
                if count != size or sha256(temp) != checksum:
                    raise ValueError(f"Asset checksum/size mismatch: {name}")
                temp.replace(target)
            finally:
                temp.unlink(missing_ok=True)
        if ocr_only:
            result = {
                "runtime": "tesseract-external",
                "model": None,
                "assets": [{"name": n, "url": u, "sha256": h, "bytes": size} for n, u, h, size in assets],
            }
            atomic_json(root / "verified-ocr.json", result)
            return result
        if external:
            binary = Path(external).expanduser().resolve()
        else:
            binary = extract_package(root / assets[0][0], root / "llama-b12359" / "-".join(platform_key()))
            verify_version(binary)
        model = (ASSETS if profile == "smol500m" else [ASSETS[0], *QWEN_ASSETS])[1][0]
        result = {
            "runtime": "llama.cpp-b12359",
            "model": model,
            "model_revision": REVISION if profile == "smol500m" else QWEN_REVISION,
            "binary_sha256": sha256(binary),
            "platform": list(platform_key()),
            **({"external_binary": str(binary)} if external else {"binary": str(binary.relative_to(root))}),
            "assets": [{"name": n, "url": u, "sha256": h, "bytes": size} for n, u, h, size in assets],
        }
        atomic_json(root / "verified-runtime.json", result)
        return result


def cpu_command(
    root: Path, port: int, token: str, threads: int = 2, profile: str = "smol500m", *, text_only: bool = False
) -> list[str]:
    if not 1 <= threads <= 4:
        raise ValueError("CPU pilot supports 1–4 threads.")
    assets = assets_for(profile)
    return [
        str(runtime_binary(root)),
        "-m",
        str(root / assets[1][0]),
        *(["--no-mmproj"] if text_only else ["--mmproj", str(root / assets[2][0])]),
        "--device",
        "none",
        "--gpu-layers",
        "0",
        "--no-mmproj-offload",
        "--no-op-offload",
        "--fit",
        "off",
        "--ctx-size",
        "4096",
        "--batch-size",
        "128",
        "--ubatch-size",
        "64",
        "--parallel",
        "1",
        "--threads",
        str(threads),
        "--threads-batch",
        str(threads),
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--api-key",
        token,
        "--no-ui",
        "--log-verbosity",
        "4" if text_only else "5",
        "--log-colors",
        "off",
    ]


@contextmanager
def vision_server(
    root: Path, threads: int | None = None, profile: str = "smol500m", *, text_only: bool = False
):
    root = root.resolve()
    threads = threads if threads is not None else int(number("ENRICHMENT_THREADS", 2, 1, 4))
    budget = memory_budget()
    verified_binary(root)
    assets = assets_for(profile)
    for name, _url, checksum, _size in assets[1 : 2 if text_only else 3]:
        if sha256(root / name) != checksum:
            raise ValueError("Model checksum changed; run setup before evaluation.")
    with lock(root / "server.lock", blocking=False):
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        token = secrets.token_urlsafe(32)
        log = root / ("server-" + str(uuid.uuid4()) + ".log")
        session = requests.Session()
        session.trust_env = False
        session.headers["Authorization"] = "Bearer " + token
        stopped = threading.Event()
        metrics = {
            "peak_sampled_rss_bytes": None,
            "rss_sampling_seconds": 0.1,
            "memory_budget_bytes": budget,
            "memory_stop_bytes": int(budget * 0.95),
            "memory_limit_exceeded": False,
            "memory_sampling_unavailable": False,
            "backend": "cpu",
            "threads": threads,
            "log": log.name,
            "cpu_verified": False,
            "model_sha256": assets[1][2],
            "projector_sha256": None if text_only else assets[2][2],
            "text_only": text_only,
        }
        started = time.monotonic()
        check_cancelled()
        with log.open("w") as output:
            process = popen_owned(
                cpu_command(
                    root, port, token, threads, profile, **({"text_only": True} if text_only else {})
                ),
                stdout=output,
                stderr=output,
                env={k: v for k, v in os.environ.items() if not k.startswith(("LLAMA_", "GGML_", "MTMD_"))},
            )

            def sample():
                while not stopped.is_set():
                    rss = process_rss(process.pid)
                    if rss is not None:
                        metrics["peak_sampled_rss_bytes"] = max(metrics["peak_sampled_rss_bytes"] or 0, rss)
                        if rss >= metrics["memory_stop_bytes"]:
                            metrics["memory_limit_exceeded"] = True
                            terminate_owned(process, force=True)
                            return
                    elif process.poll() is None:
                        metrics["memory_sampling_unavailable"] = True
                        terminate_owned(process, force=True)
                        return
                    stopped.wait(0.1)

            sampler = threading.Thread(target=sample, daemon=True)
            try:
                sampler.start()
                address = f"http://127.0.0.1:{port}"
                startup_timeout = number("ENRICHMENT_STARTUP_SECONDS", 180, 15, 600)
                deadline = started + startup_timeout
                while time.monotonic() < deadline:
                    check_memory(metrics)
                    if process.poll() is not None:
                        raise RuntimeError("Owned vision server exited. Inspect its private runtime log.")
                    try:
                        if (
                            session.get(address + "/health", timeout=1, allow_redirects=False).status_code
                            == 200
                        ):
                            break
                    except requests.RequestException:
                        pass
                    stopped.wait(0.25)
                else:
                    raise RuntimeError(f"CPU runtime startup exceeded {startup_timeout:g} seconds.")
                check_memory(metrics)
                if metrics["peak_sampled_rss_bytes"] is None:
                    raise RuntimeError("Cannot measure model memory; inference is disabled. Install psutil.")
                metrics["startup_seconds"] = round(time.monotonic() - started, 3)
                # Both model and projector must actually log CPU placement, not just request it.
                text = log.read_text(errors="replace")
                cpu_lines = [line for line in text.splitlines() if "CPU" in line or "cpu" in line]
                metrics["cpu_evidence"] = cpu_lines[-20:]
                metrics["cpu_verified"] = cpu_placement(text, text_only)
                if not metrics["cpu_verified"]:
                    raise RuntimeError(
                        "Runtime did not provide CPU placement evidence; inference is disabled."
                    )
                yield session, address, metrics
            finally:
                stopped.set()
                close_owned(process)
                if sampler.ident is not None:
                    sampler.join(timeout=2)
                untrack(process)
                session.close()
                check_memory(metrics)
