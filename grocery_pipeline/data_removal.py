"""Protected worker adapter for targeted data removal."""

from __future__ import annotations

import json
import sys

from flyer_ingest import AlreadyRunning, clear_flyer_data, compact_flyer_storage, remove_updates
from grocery_pipeline.common.config import Config
from grocery_pipeline.files import remove_files
from grocery_pipeline.statscan.remove import compact_monthly_storage, remove_imports
from grocery_pipeline.matcher.remove import clear_comparisons, compact_comparison_storage, remove_builds


def main() -> int:
    compacting = False
    try:
        raw = sys.stdin.read(8193)
        if len(raw) > 8192:
            raise ValueError("Removal request is too large.")
        request = json.loads(raw)
        config = Config.env()
        compacting = isinstance(request, dict) and set(request) == {"compact"}
        if compacting:
            if request["compact"] not in ("flyers", "matcher", "statscan"):
                raise ValueError("Choose a valid dataset to compact.")
            result = (
                compact_flyer_storage(str(config.flyer))
                if request["compact"] == "flyers"
                else compact_monthly_storage(config)
                if request["compact"] == "statscan"
                else compact_comparison_storage(config)
            )
        elif isinstance(request, dict) and set(request) == {"files", "fingerprint"}:
            selection = request["files"]
            if (
                not isinstance(selection, dict)
                or selection.get("kind") not in ("backups", "downloads")
                or not (
                    set(selection) == {"kind", "ids"}
                    and isinstance(selection["ids"], list)
                    or set(selection) == {"kind", "all"}
                    and selection["all"] is True
                )
            ):
                raise ValueError("Invalid file selection.")
            if request["fingerprint"] is not None and (
                not isinstance(request["fingerprint"], str) or len(request["fingerprint"]) != 64
            ):
                raise ValueError("Invalid file preview.")
            result = remove_files(config, selection["kind"], selection.get("ids"), request["fingerprint"])
        elif isinstance(request, dict) and set(request) == {"clear", "fingerprint"}:
            if (
                request["clear"] not in ("flyers", "matcher", "statscan")
                or request["fingerprint"] is not None
                and (not isinstance(request["fingerprint"], str) or len(request["fingerprint"]) != 64)
            ):
                raise ValueError("Invalid clear-dataset request.")
            if request["clear"] == "flyers":
                result = clear_flyer_data(
                    str(config.flyer), config.state / "cleanup-backups", request["fingerprint"]
                )
            elif request["clear"] == "statscan":
                result = remove_imports(config, None, request["fingerprint"])
            else:
                result = clear_comparisons(config, request["fingerprint"])
        else:
            if not isinstance(request, dict) or set(request) not in (
                {"target", "fingerprint"},
                {"targets", "fingerprint"},
            ):
                raise ValueError("Invalid removal request.")
            targets = [request["target"]] if "target" in request else request["targets"]
            fingerprint = request["fingerprint"]
            if (
                not isinstance(targets, list)
                or not 1 <= len(targets) <= 100
                or any(
                    not isinstance(target, dict)
                    or set(target) != {"dataset", "id"}
                    or target["dataset"] not in ("flyers", "matcher", "statscan")
                    or type(target["id"]) is not int
                    or target["id"] < 1
                    for target in targets
                )
                or len({target["dataset"] for target in targets}) != 1
                or len({target["id"] for target in targets}) != len(targets)
                or fingerprint is not None
                and (not isinstance(fingerprint, str) or len(fingerprint) != 64)
            ):
                raise ValueError("Select up to 100 unique updates from one dataset.")
            ids = [target["id"] for target in targets]
            if targets[0]["dataset"] == "flyers":
                result = remove_updates(str(config.flyer), config.state / "cleanup-backups", ids, fingerprint)
            elif targets[0]["dataset"] == "statscan":
                result = remove_imports(config, ids, fingerprint)
            else:
                result = remove_builds(config, ids, fingerprint)
    except (AlreadyRunning, BlockingIOError):
        result = {"status": 409, "error": "Data is updating. Wait for it to finish and try again."}
    except ValueError as error:
        result = {"status": 409, "error": str(error)}
    except Exception:
        result = {
            "status": 503,
            "error": "Storage cleanup could not finish. Try Reclaim space again."
            if compacting
            else "Removal could not finish. Review the update again to check its current data.",
        }
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
