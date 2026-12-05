"""Offline checks for persistent container initialization and access boundaries."""

import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]


def container_env(directory):
    env = {**os.environ, "DATASET_REFRESH_ENABLED": "0"}
    env.pop("PIPELINE_LOCAL_BOUND", None)
    for name, relative in {
        "FLYER_DB": "sources/flyers.db",
        "STATSCAN_DB": "sources/statscan.db",
        "BENCHMARK_DB": "sources/benchmark.db",
        "USER_DB": "user/user.db",
        "PIPELINE_STATE_DIR": "state",
        "PIPELINE_RAW_DIR": "raw",
        "FLYER_PRICE_OVERRIDES": "overrides/item-prices.json",
        "FLYER_CATEGORY_OVERRIDES": "overrides/item-categories.json",
    }.items():
        env[name] = str(directory / relative)
    return env


def run(env):
    return subprocess.run(
        [sys.executable, str(ROOT / "docker/initialize.py")],
        env=env,
        capture_output=True,
        text=True,
    )


def test_initialization_preserves_state_and_seeds_only_missing_overlays(tmp_path):
    env = container_env(tmp_path)
    assert run(env).returncode == 0
    price = Path(env["FLYER_PRICE_OVERRIDES"])
    assert json.loads(price.read_text()) == json.loads((ROOT / "data/curated/item-prices.json").read_text())
    # A restart or new image must never overwrite runtime corrections or a DB.
    price.write_text('{"version":1,"entries":[],"sentinel":"operator data"}')
    source = Path(env["FLYER_DB"])
    source.write_bytes(b"existing source bytes")
    category = Path(env["FLYER_CATEGORY_OVERRIDES"])
    category.unlink()
    assert run(env).returncode == 0
    assert "operator data" in price.read_text()
    assert source.read_bytes() == b"existing source bytes"
    assert json.loads(category.read_text()) == json.loads(
        (ROOT / "data/curated/item-categories.json").read_text()
    )
    assert sorted(path.name for path in price.parent.iterdir()) == [
        "item-categories.json",
        "item-prices.json",
    ]


@pytest.mark.parametrize(
    "settings",
    [
        {"DATASET_REFRESH_ENABLED": "local"},
        {"PIPELINE_LOCAL_BOUND": "1"},
        {"DATASET_REFRESH_ENABLED": "token", "DATASET_REFRESH_TOKEN": ""},
        {"DATASET_REFRESH_ENABLED": "token", "DATASET_REFRESH_TOKEN": "  "},
        {"DATASET_REFRESH_ENABLED": "unexpected"},
    ],
)
def test_unsafe_container_authorization_fails_before_creating_state(tmp_path, settings):
    env = {**container_env(tmp_path), **settings}
    assert run(env).returncode != 0
    assert not list(tmp_path.iterdir())


def test_explicit_token_mode_can_initialize(tmp_path):
    env = {
        **container_env(tmp_path),
        "DATASET_REFRESH_ENABLED": "token",
        "DATASET_REFRESH_TOKEN": "synthetic-container-test-token",
    }
    assert run(env).returncode == 0
