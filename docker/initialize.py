"""Prepare writable container state without replacing existing corrections."""

import os
from pathlib import Path
import tempfile


def initialize() -> None:
    mode = os.environ.get("DATASET_REFRESH_ENABLED", "0")
    if os.environ.get("PIPELINE_LOCAL_BOUND") or mode not in {"0", "token"}:
        raise ValueError("Containers require DATASET_REFRESH_ENABLED=0 or token; local mode is unavailable.")
    if mode == "token" and not os.environ.get("DATASET_REFRESH_TOKEN", "").strip():
        raise ValueError("Token mode requires a nonempty DATASET_REFRESH_TOKEN.")

    for name in ("FLYER_DB", "STATSCAN_DB", "BENCHMARK_DB", "USER_DB"):
        Path(os.environ[name]).parent.mkdir(parents=True, exist_ok=True)
    for name in ("PIPELINE_STATE_DIR", "PIPELINE_RAW_DIR"):
        Path(os.environ[name]).mkdir(parents=True, exist_ok=True)

    seeds = Path(__file__).resolve().parents[1] / "data" / "curated"
    for name, filename in (
        ("FLYER_PRICE_OVERRIDES", "item-prices.json"),
        ("FLYER_CATEGORY_OVERRIDES", "item-categories.json"),
    ):
        target = Path(os.environ[name])
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            continue
        # Publish a complete seed only if absent, including during concurrent startup.
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
            staged = Path(temporary.name)
            try:
                temporary.write((seeds / filename).read_bytes())
                temporary.flush()
                os.fsync(temporary.fileno())
                try:
                    os.link(staged, target)
                except FileExistsError:
                    pass
            finally:
                staged.unlink(missing_ok=True)


if __name__ == "__main__":
    initialize()
