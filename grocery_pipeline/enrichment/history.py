"""Small source-scoped automatic audit records, separate from flyer databases."""

import hashlib
import json
from grocery_pipeline.common.db import atomic_json, digest, lock, now, read_json


def identity(item):
    return json.dumps(
        [
            item[k]
            for k in [
                "source_flyer_id",
                "source_item_id",
                "merchant",
                "name",
                "brand",
                "valid_from",
                "valid_to",
            ]
        ],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def record(root, item, stage, outcome, *, result=None, message=None):
    key = identity(item)
    path = root / "item-history" / (hashlib.sha256(key.encode()).hexdigest() + ".json")
    with lock(path.with_suffix(".lock")):
        state = read_json(path, {})
        if state.get("source_hash") != item["content_hash"] or state.get("source_price") != item["price"]:
            if state:
                archive = (
                    root
                    / "item-history"
                    / "archive"
                    / (digest([key, state.get("source_hash"), state.get("source_price")]) + ".json")
                )
                atomic_json(archive, state)
            state = {k: state[k] for k in ["activity_cleared_at", "hidden_manual_activity"] if k in state}
        if outcome == "skipped" and state.get("outcome") == "skipped" and state.get("result") == result:
            return
        event = {"at": now(), "stage": stage, "outcome": outcome}
        if message:
            event["message"] = message
        events = state.get("events", [])
        # Cache reuse does not pretend the item was classified a second time.
        if (
            result
            and state.get("outcome") == "succeeded"
            and state.get("stage") == "validation"
            and state.get("result", {}).get("extracted_at") == result.get("extracted_at")
            and (
                not result.get("analysis_snapshot")
                or state.get("result", {}).get("analysis_snapshot") == result["analysis_snapshot"]
            )
            and state.get("result", {}).get("status") == result.get("status")
            and state.get("result", {}).get("fields") == result.get("fields")
            and state.get("result", {}).get("field_origins") == result.get("field_origins")
            and (
                not result.get("application")
                or state.get("result", {}).get("application") == result["application"]
            )
            and state.get("result", {}).get("detail_evidence") == result.get("detail_evidence")
            and state.get("result", {}).get("reference_classification")
            == result.get("reference_classification")
        ):
            return
        if (
            result
            and result.get("extracted_at")
            and not result.get("analysis_snapshot")
            and state.get("result", {}).get("extracted_at") != result["extracted_at"]
        ):
            events = [
                *events,
                {
                    "at": result["extracted_at"],
                    "stage": "llm",
                    "outcome": "succeeded",
                    "message": "The model returned structured offer details.",
                },
            ]
        state.update(
            version=1,
            identity=key,
            source_hash=item["content_hash"],
            source_price=item["price"],
            updated_at=event["at"],
            stage=stage,
            outcome=outcome,
            events=[*events, event],
        )
        if result:
            state["result"] = {
                k: result[k]
                for k in [
                    "status",
                    "extracted_at",
                    "fields",
                    "issues",
                    "code",
                    "reason",
                    "phase",
                    "field_origins",
                    "reconciliation_version",
                    "application",
                    "detail_evidence",
                    "reference_classification",
                    "analysis_snapshot",
                    "stages",
                    "clarification",
                ]
                if k in result
            }
        atomic_json(path, state)
