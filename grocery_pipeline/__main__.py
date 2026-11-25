"""python -m grocery_pipeline: refresh-statscan, match, refresh-all, status."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import atomic_json, now, readonly, read_json


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", choices=["refresh-statscan", "match", "refresh-all", "status", "enqueue", "worker"]
    )
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--archive", type=Path, help="Replay a previously downloaded archive (CLI only)")
    parser.add_argument("--dataset", choices=["statscan", "matcher", "flyers", "enrichment"])
    parser.add_argument("--job-id")
    parser.add_argument("--analysis-action", choices=["auto", "start", "resume", "restart"], default="auto")
    parser.add_argument("--analysis-item-id", type=int)
    parser.add_argument("--analysis-item-key")
    parser.add_argument("--flyer-id", action="append", default=None)
    parser.add_argument("--analysis-selection", type=json.loads)
    args = parser.parse_args()
    config = Config.env()
    try:
        from grocery_pipeline.jobs import execute, enqueue, worker

        def progress(stage: str) -> None:
            print(json.dumps({"stage": stage, "at": now()}), file=sys.stderr, flush=True)

        if args.command == "status":
            result = {"last_failure": read_json(config.state / "last-failure.json")}
            for name, path, table in [
                ("flyers", config.flyer, "fetch_runs"),
                ("statscan", config.statscan, "ingest_runs"),
                ("matcher", config.benchmark, "build_runs"),
            ]:
                if path.exists():
                    with readonly(path) as conn:
                        row = conn.execute(f"SELECT * FROM {table} ORDER BY id DESC LIMIT 1").fetchone()
                        result[name] = dict(row) if row else None
                else:
                    result[name] = None
        elif args.command == "enqueue":
            result = enqueue(
                config,
                args.dataset or "statscan",
                args.force,
                args.analysis_action,
                **(
                    {"analysis_selection": args.analysis_selection}
                    if args.analysis_selection is not None
                    else {}
                ),
                **({"flyer_ids": args.flyer_id} if args.flyer_id is not None else {}),
                **(
                    {"item_id": args.analysis_item_id, "item_key": args.analysis_item_key}
                    if args.analysis_item_id is not None
                    else {}
                ),
            )
        elif args.command == "worker":
            if not args.job_id:
                parser.error("worker requires --job-id")
            result = worker(config, args.job_id)
        else:
            result = execute(
                config,
                "matcher" if args.command == "match" else "statscan",
                args.force,
                args.archive,
                progress,
            )
        print(json.dumps(result, ensure_ascii=False))
        return 1 if result.get("matching_error") else 0
    except Exception as error:
        record = {"status": "failed", "command": args.command, "finished_at": now(), "error": str(error)}
        atomic_json(config.state / "last-failure.json", record)
        print(json.dumps(record), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
