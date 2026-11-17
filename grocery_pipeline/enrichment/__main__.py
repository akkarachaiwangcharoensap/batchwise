"""Local flyer evidence pilot: capture/review and CPU extraction; never applies matches."""

import argparse
import json
import os
import signal
from pathlib import Path

from grocery_pipeline.enrichment.capture import capture, review, run_dir
from grocery_pipeline.common.db import read_json


def main() -> int:
    def cancelled(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, cancelled)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["capture", "status", "review", "setup", "evaluate"])
    parser.add_argument(
        "--runtime",
        type=Path,
        default=Path(
            os.environ.get(
                "ENRICHMENT_RUNTIME_DIR",
                str(Path(os.environ.get("PIPELINE_STATE_DIR", "data/state")) / "enrichment-runtime"),
            )
        ),
    )
    parser.add_argument("--engine", choices=["ocr", "vision"], default="ocr")
    parser.add_argument("--model", choices=["smol500m", "qwen2b"], default="smol500m")
    parser.add_argument(
        "--ocr-only", action="store_true", help="Setup only pinned English/French OCR data, without models"
    )
    parser.add_argument("--image-edge", type=int, choices=[512, 768, 1024], default=1024)
    parser.add_argument("--include-unreviewed", action="store_true")
    parser.add_argument("--budget", type=int, default=900)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(os.environ.get("ENRICHMENT_CAPTURE_DIR", "data/raw/enrichment/captures")),
    )
    parser.add_argument("--db", type=Path, default=Path(os.environ.get("FLYER_DB", "flyers.db")))
    parser.add_argument("--run", help="Resume/read an existing run UUID")
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--flyers", type=int, default=3)
    parser.add_argument("--item-id", type=int, action="append")
    parser.add_argument("--scope", choices=["active", "retained"], default="active")
    parser.add_argument("--timeout", type=int, default=45)
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--decision", choices=["accepted", "rejected"])
    parser.add_argument("--note", default="")
    args = parser.parse_args()
    try:
        if args.command == "setup":
            from grocery_pipeline.enrichment.runtime import setup

            value = setup(
                args.runtime,
                progress=lambda message: print(message, flush=True),
                profile=args.model,
                ocr_only=args.ocr_only,
            )
            result = {"status": "ready", "runtime": value["runtime"], "model": value["model"]}
            code = 0
        elif args.command == "evaluate":
            from grocery_pipeline.enrichment.extract import evaluate

            if not args.run:
                parser.error("evaluate requires --run")
            value = evaluate(
                args.output,
                args.run,
                args.runtime,
                engine=args.engine,
                limit=args.limit,
                include_unreviewed=args.include_unreviewed,
                timeout=args.timeout,
                budget=args.budget,
                threads=args.threads,
                profile=args.model,
                image_edge=args.image_edge,
            )
            result = {
                k: value.get(k)
                for k in [
                    "status",
                    "metrics",
                    "runtime",
                    "elapsed_seconds",
                    "inference_calls",
                    "cache_hits",
                    "report_file",
                    "error",
                ]
            }
            code = 0 if value["status"] == "done" else 1
        elif args.command == "capture":
            result = capture(
                args.db,
                args.output,
                limit=args.limit,
                flyers=args.flyers,
                ids=args.item_id,
                scope=args.scope,
                identifier=args.run,
                retry_failed=args.retry_failed,
                timeout=args.timeout,
            )
            code = 0 if result["status"] == "done" else 1
            result = {
                "run": result["id"],
                "status": result["status"],
                "counts": result["counts"],
                "review_file": str(args.output.resolve() / result["id"] / "review.html"),
            }
        elif args.command == "status":
            if not args.run:
                parser.error("status requires --run")
            result = read_json(run_dir(args.output, args.run) / "manifest.json")
            code = 0
        else:
            if not args.run or not args.item_id or len(args.item_id) != 1 or not args.decision:
                parser.error("review requires --run, one --item-id and --decision")
            result = review(args.output, args.run, args.item_id[0], args.decision, args.note)
            code = 0
        print(json.dumps(result, ensure_ascii=False))
        return code
    except (OSError, ValueError, RuntimeError) as error:
        print(json.dumps({"status": "failed", "error": str(error)}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
