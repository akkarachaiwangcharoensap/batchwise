"""Bounded screenshot inventory, durable progress, resume and human review."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import html
import json
import re
from pathlib import Path
import subprocess
import time
import uuid
from typing import Callable
from grocery_pipeline.enrichment.control import check_cancelled, track, untrack, terminate_owned

from grocery_pipeline.common.db import atomic_json, digest, lock, now, readonly, read_json

VERSION = "capture-4"
MAX_ITEMS = 100
ROOT = Path(__file__).resolve().parents[2]


def inventory(
    database: Path,
    limit: int = 12,
    flyers: int = 3,
    ids: list[int] | None = None,
    scope: str = "active",
    strict_ids: bool = True,
) -> list[dict]:
    if not 1 <= limit <= MAX_ITEMS or not 1 <= flyers <= 3 or scope not in {"active", "retained"}:
        raise ValueError("Pilot limits: 1–100 items, 1–3 flyers, active or retained scope.")
    ids = list(dict.fromkeys(ids or []))
    if len(ids) > limit or any(type(i) is not int or i < 1 for i in ids):
        raise ValueError("Supply positive item IDs within the item limit.")
    where, params = [], []
    if scope == "active":
        where.extend(["COALESCE(i.valid_from,f.valid_from)<=?", "COALESCE(i.valid_to,f.valid_to)>=?"])
        instant = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        params.extend([instant, instant])
    if ids:
        where.append("i.id IN (" + ",".join("?" for _ in ids) + ")")
        params.extend(ids)
    with readonly(database.resolve()) as conn:
        # A per-flyer cap bounds memory even on a large retained database.
        rows = [
            dict(r)
            for r in conn.execute(
                """WITH ranked AS (
              SELECT i.id item_id,i.source_item_id,i.name,i.brand,i.price,i.item_url,
                i.content_hash,i.raw_json,COALESCE(i.valid_from,f.valid_from) valid_from,
                COALESCE(i.valid_to,f.valid_to) valid_to,f.source_flyer_id,f.flyer_url,
                f.valid_from flyer_from,f.valid_to flyer_to,m.name merchant,
                ROW_NUMBER() OVER(PARTITION BY f.id ORDER BY i.id) position
              FROM items i JOIN flyers f ON f.id=i.flyer_id
              JOIN merchants m ON m.id=f.merchant_id WHERE """
                + (" AND ".join(where) or "1")
                + ") SELECT * FROM ranked WHERE position<=? ORDER BY flyer_from DESC,source_flyer_id,position",
                [*params, limit],
            )
        ]
    groups: dict[str, list[dict]] = {}
    for row in rows:
        groups.setdefault(row["source_flyer_id"], []).append(row)
    if ids and strict_ids and ({r["item_id"] for r in rows} != set(ids) or len(groups) > flyers):
        raise ValueError("Some selected items are missing/outside scope, or exceed the flyer limit.")
    selected = []
    buckets = list(groups.values())[:flyers]
    for position in range(limit):
        for bucket in buckets:
            if position < len(bucket) and len(selected) < limit:
                selected.append(bucket[position])
    return [prepare_item(item) for item in selected]


def prepare_item(item: dict) -> dict:
    raw = json.loads(item.pop("raw_json") or "{}")
    item.pop("position", None)
    item["display_type"] = raw.get("display_type")
    item["source_dates"] = {k: str(raw.get(k) or item[k] or "")[:10] for k in ["valid_from", "valid_to"]}
    item["key"] = digest(
        [item["source_flyer_id"], item["source_item_id"], item["flyer_from"], item["flyer_to"]]
    )
    item["fingerprint"] = digest(item)
    return item


def source_inventory(database: Path, ids: list[int] | None = None) -> list[dict]:
    """Uncapped retained inventory; only internal weekly workers use this interface."""
    if ids is not None and not ids:
        return []
    where = " WHERE i.id IN (" + ",".join("?" for _ in ids) + ")" if ids else ""
    with readonly(database.resolve()) as conn:
        return [
            prepare_item(dict(row))
            for row in conn.execute(
                """SELECT i.id item_id,i.source_item_id,i.name,i.brand,i.price,i.item_url,i.category,
            i.content_hash,i.raw_json,COALESCE(i.valid_from,f.valid_from) valid_from,
            COALESCE(i.valid_to,f.valid_to) valid_to,f.source_flyer_id,f.flyer_url,
            f.valid_from flyer_from,f.valid_to flyer_to,m.name merchant
            FROM items i JOIN flyers f ON f.id=i.flyer_id JOIN merchants m ON m.id=f.merchant_id"""
                + where
                + " ORDER BY f.source_flyer_id,i.id",
                ids or [],
            )
        ]


def run_dir(root: Path, identifier: str) -> Path:
    if str(uuid.UUID(identifier)) != identifier:
        raise ValueError("Run ID must be a canonical UUID.")
    directory = root.resolve() / identifier
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("Capture run does not exist.")
    return directory


def image_valid(directory: Path, item: dict) -> bool:
    if not re.fullmatch(r"[a-f0-9]{64}", item.get("key", "")):
        return False
    filename = item.get("screenshot", "")
    if filename != item["key"] + ".png":
        return False
    pages = item.get("screenshots", [{"screenshot": filename, "sha256": item.get("sha256")}])
    if not isinstance(pages, list) or not 1 <= len(pages) <= 6:
        return False
    if pages[0].get("screenshot") != filename or pages[0].get("sha256") != item.get("sha256"):
        return False
    for index, page in enumerate(pages):
        expected = item["key"] + (f"-{index}" if index else "") + ".png"
        file = directory / expected
        if page.get("screenshot") != expected or file.is_symlink() or not file.is_file():
            return False
        if hashlib.sha256(file.read_bytes()).hexdigest() != page.get("sha256"):
            return False
    return True


def save(directory: Path, manifest: dict) -> None:
    manifest["updated_at"] = now()
    counts: dict[str, int] = {}
    for item in manifest["items"]:
        counts[item["status"]] = counts.get(item["status"], 0) + 1
    manifest["counts"] = counts
    atomic_json(directory / "manifest.json", manifest)
    cards = []

    def esc(value):
        return html.escape(str(value), quote=True)

    for item in manifest["items"]:
        image = "<p>No verified screenshot.</p>"
        if image_valid(directory, item):
            image = "".join(
                f'<p>Capture {index + 1}</p><a href="{esc(page["screenshot"])}">'
                f'<img loading="lazy" src="{esc(page["screenshot"])}" alt="Source offer capture {index + 1}"></a>'
                for index, page in enumerate(item.get("screenshots", [{"screenshot": item["screenshot"]}]))
            )
        cards.append(
            f"<article><h2>{esc(item['name'])}</h2><p>{esc(item['merchant'])} · "
            f"item {item['item_id']} · {esc(item['status'])} · review "
            f"{esc(item.get('review', {}).get('decision', 'pending'))}</p>"
            f"<p>{esc(item.get('message', 'Waiting'))}</p>{image}"
            f"<details><summary>Source text and capture evidence</summary><pre>"
            f"{esc(json.dumps(item.get('evidence', {}), ensure_ascii=False, indent=2))}"
            "</pre></details></article>"
        )
    refresh = '<meta http-equiv="refresh" content="3">' if manifest["status"] in {"queued", "running"} else ""
    report = f"""<!doctype html><html lang="en"><meta charset="utf-8">{refresh}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>Flyer capture review</title><style>
body{{font:16px system-ui;max-width:1100px;margin:24px auto;padding:0 16px;background:#faf9f6}}
article{{padding:20px;border:1px solid #ccc;margin:20px 0;background:white}}img{{max-width:100%;height:auto}}
pre{{white-space:pre-wrap;overflow-wrap:anywhere}}h2{{font-size:20px}}
</style><h1>Flyer capture review</h1><p>Run {esc(manifest["id"])} · {esc(manifest["status"])}
 · {esc(counts)}</p><p>Review correct product, flyer dates, readable offer text and complete conditions.
Captures are evidence candidates, not approved quantities or matches. Reload for current progress.</p>
{"".join(cards)}</html>"""
    temp = directory / "review.html.tmp"
    temp.write_text(report)
    temp.replace(directory / "review.html")


def event(directory: Path, value: dict) -> None:
    value = {"at": now(), **value}
    line = json.dumps(value, ensure_ascii=False)
    with (directory / "events.jsonl").open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)


def capture(
    database: Path,
    root: Path,
    *,
    limit: int = 12,
    flyers: int = 3,
    ids: list[int] | None = None,
    scope: str = "active",
    identifier: str | None = None,
    retry_failed: bool = False,
    timeout: int = 45,
    selected: list[dict] | None = None,
    progress: Callable[[dict], None] = lambda _: None,
    log_events: bool = True,
    only_ids: set[int] | None = None,
) -> dict:
    def log(value):
        if log_events:
            event(directory, value)

    if not 5 <= timeout <= 90:
        raise ValueError("Capture timeout must be 5–90 seconds per item.")
    if identifier and (selected is None or (root.resolve() / identifier).exists()):
        directory = run_dir(root, identifier)
    else:
        inputs = selected if selected is not None else inventory(database, limit, flyers, ids, scope)
        if selected is not None:
            if not 1 <= len(selected) <= MAX_ITEMS:
                raise ValueError("Internal capture batches must contain 1–100 items.")
            scope = "weekly"
        if not inputs:
            raise ValueError("No flyer items in the requested scope.")
        identifier = identifier or str(uuid.uuid4())
        if str(uuid.UUID(identifier)) != identifier:
            raise ValueError("Run ID must be a canonical UUID.")
        directory = root.resolve() / identifier
        directory.mkdir(parents=True, mode=0o700)
        save(
            directory,
            {
                "version": 1,
                "adapter": VERSION,
                "id": identifier,
                "status": "queued",
                "started_at": now(),
                "scope": scope,
                "timeout_seconds": timeout,
                "database": str(database.resolve()),
                "items": [{**it, "status": "pending", "attempts": 0} for it in inputs],
            },
        )
    with lock(directory / "worker.lock", blocking=False):
        manifest = read_json(directory / "manifest.json")
        if manifest["database"] != str(database.resolve()) or manifest["adapter"] != VERSION:
            raise ValueError("Resume requires the original source path and capture adapter.")
        fresh = (
            source_inventory(database, [i["item_id"] for i in manifest["items"]])
            if manifest["scope"] == "weekly"
            else inventory(
                database, MAX_ITEMS, 3, [i["item_id"] for i in manifest["items"]], "retained", False
            )
        )
        current = {it["key"]: it["fingerprint"] for it in fresh}
        pending = []
        for item in manifest["items"]:
            if only_ids is not None and item["item_id"] not in only_ids:
                continue
            if current.get(item["key"]) != item["fingerprint"]:
                item.update(
                    status="failed", code="source_changed", message="Source item changed; start a new run."
                )
                item.pop("review", None)
            elif item["status"] == "captured" and image_valid(directory, item):
                continue
            elif item["status"] != "failed" or retry_failed or item.get("sha256"):
                item.update(status="pending")
                item.pop("review", None)
                pending.append(item)
        manifest.update(status="running", finished_at=None)
        manifest.pop("error", None)
        pass_started = now()
        save(directory, manifest)
        log(
            {
                "stage": "inventory",
                "run": identifier,
                "total": len(manifest["items"]),
                "remaining": len(pending),
            },
        )
        child = None
        started = time.monotonic()
        try:
            check_cancelled()
            if pending:
                child = subprocess.Popen(
                    ["node", "--import", "tsx", "scripts/flyer-capture.ts"],
                    cwd=ROOT,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    text=True,
                )
                track(child)
                check_cancelled()
                child.stdin.write(
                    json.dumps({"directory": str(directory), "timeout": timeout * 1000, "items": pending})
                )
                child.stdin.close()
                by_key = {it["key"]: it for it in pending}
                for line in child.stdout:
                    check_cancelled()
                    value = json.loads(line)
                    if value.get("kind") == "runtime":
                        manifest["runtime"] = {k: value[k] for k in ("browser", "node", "platform", "arch")}
                        save(directory, manifest)
                    log(
                        {
                            k: v
                            for k, v in value.items()
                            if k
                            in {"kind", "stage", "key", "item_id", "status", "code", "message", "duration_ms"}
                        },
                    )
                    if value.get("kind") == "result":
                        item = by_key[value["key"]]
                        item["attempts"] += 1
                        item.update({k: v for k, v in value.items() if k not in {"kind", "key"}})
                        if item["status"] == "captured" and not image_valid(directory, item):
                            item.update(
                                status="failed",
                                code="invalid_screenshot",
                                message="Screenshot checksum failed.",
                            )
                        save(directory, manifest)
                    progress(value)
                check_cancelled()
                if child.wait() != 0:
                    raise RuntimeError("Capture browser worker failed; check terminal output and resume.")
            manifest["status"] = (
                "partial" if any(it["status"] != "captured" for it in manifest["items"]) else "done"
            )
        except KeyboardInterrupt:
            manifest["status"] = "cancelled"
        except Exception as error:
            manifest.update(status="failed", error=str(error))
        finally:
            if child and child.poll() is None:
                terminate_owned(child)
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    terminate_owned(child, force=True)
                    child.wait()
            if child:
                untrack(child)
            manifest.update(finished_at=now(), elapsed_seconds=round(time.monotonic() - started, 2))
            manifest.setdefault("passes", []).append(
                {
                    "started_at": pass_started,
                    "finished_at": manifest["finished_at"],
                    "status": manifest["status"],
                    "elapsed_seconds": manifest["elapsed_seconds"],
                    "items_requested": len(pending),
                    "timeout_seconds": timeout,
                }
            )
            save(directory, manifest)
            log(
                {
                    "stage": manifest["status"],
                    "run": identifier,
                    "counts": manifest["counts"],
                    "elapsed_seconds": manifest["elapsed_seconds"],
                },
            )
        return manifest


def review(root: Path, identifier: str, item_id: int, decision: str, note: str) -> dict:
    if decision not in {"accepted", "rejected"} or not note.strip() or len(note) > 1000:
        raise ValueError("Review needs accepted/rejected and a nonempty note (at most 1,000 characters).")
    directory = run_dir(root, identifier)
    with lock(directory / "worker.lock", blocking=False):
        manifest = read_json(directory / "manifest.json")
        item = next((it for it in manifest["items"] if it["item_id"] == item_id), None)
        if not item or item["status"] != "captured" or not image_valid(directory, item):
            raise ValueError("Only an intact captured screenshot can be reviewed.")
        item["review"] = {
            "decision": decision,
            "note": note.strip(),
            "at": now(),
            "sha256": item["sha256"],
            "screenshots_hash": digest(item.get("screenshots", [])),
        }
        save(directory, manifest)
        event(directory, {"stage": "review", "item_id": item_id, "decision": decision})
        return item["review"]
