"""Configuration shared by CLI and background workers (no import-time I/O)."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path


def number(name: str, default: float, minimum: float = 0, maximum: float = 1e9) -> float:
    value = float(os.environ.get(name, default))
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}")
    return value


@dataclass(frozen=True)
class Config:
    flyer: Path
    statscan: Path
    benchmark: Path
    raw: Path
    state: Path
    seeds: Path
    source: str
    near: float = 3
    max_age: int = 120
    retention: int = 90
    max_drop: float = 0.2
    malformed: float = 0.005

    @classmethod
    def env(cls) -> "Config":
        flyer = Path(os.environ.get("FLYER_DB", "flyers.db")).resolve()
        return cls(
            flyer,
            Path(os.environ.get("STATSCAN_DB", flyer.parent / "statscan.db")).resolve(),
            Path(os.environ.get("BENCHMARK_DB", flyer.parent / "benchmark.db")).resolve(),
            Path(os.environ.get("PIPELINE_RAW_DIR", "data/raw")).resolve(),
            Path(os.environ.get("PIPELINE_STATE_DIR", "data/state")).resolve(),
            Path(os.environ.get("BENCHMARK_SEEDS", "data/curated/overrides.json")).resolve(),
            os.environ.get("STATSCAN_SOURCE_URL", "https://www150.statcan.gc.ca/n1/tbl/csv/18100245-eng.zip"),
            number("NEAR_BENCHMARK_PCT", 3, 0, 100),
            int(number("BENCHMARK_MAX_AGE_DAYS", 120, 1, 3650)),
            int(number("BENCHMARK_RETENTION_DAYS", 90, 1, 3650)),
            number("STATSCAN_MAX_ROW_DROP", 0.2, 0, 1),
            number("STATSCAN_MAX_MALFORMED", 0.005, 0, 1),
        )
