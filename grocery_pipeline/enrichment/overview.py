"""Read-only UI inventory. Reuse worker scope rules; never capture or infer."""

from datetime import datetime, timedelta, timezone
import json
import re
from zoneinfo import ZoneInfo

from grocery_pipeline.common.config import Config
from grocery_pipeline.common.db import readonly, read_json
from grocery_pipeline.enrichment.capture import source_inventory
from grocery_pipeline.enrichment.eligibility import active_dates, exclusion
from grocery_pipeline.enrichment.history import identity
from grocery_pipeline.enrichment.weekly import analysis_category, analysis_exclusion, scope_categories


def inactive_reason(item, instant):
    try:
        dates = []
        for key in ("flyer_from", "flyer_to", "valid_from", "valid_to"):
            date = datetime.fromisoformat(item[key].replace("Z", "+00:00"))
            dates.append(date.replace(tzinfo=date.tzinfo or timezone.utc))
    except (ValueError, TypeError, AttributeError, KeyError):
        return "undated"
    if dates[0] > dates[1] or dates[2] > dates[3]:
        return "undated"
    if dates[1] < instant or dates[3] < instant:
        return "expired"
    return "upcoming"


def overview(config):
    instant = datetime.now(timezone.utc)
    today = instant.astimezone(ZoneInfo("America/Toronto")).date()
    week = (today - timedelta(days=(today.weekday() - 3) % 7)).isoformat()
    inventory = source_inventory(config.flyer) if config.flyer.exists() else []
    categories = scope_categories(config)
    excluded = dict(expired=0, upcoming=0, undated=0, unsupported_category=0, non_product=0)
    eligible = []
    for item in inventory:
        item["analysis_category"] = analysis_category(config, item, categories)
        if not active_dates(item, instant):
            excluded[inactive_reason(item, instant)] += 1
        elif reason := analysis_exclusion(config, item, categories):
            excluded["unsupported_category" if reason == "unsupported_category" else "non_product"] += 1
        else:
            eligible.append(item)
    logos = {}
    if config.flyer.exists():
        with readonly(config.flyer) as db:
            logos = {
                row["name"]: row["logo_url"] for row in db.execute("SELECT name,logo_url FROM merchants")
            }
    # Count active product entries in every known category, independently of the default five.
    choices = {}
    for item in inventory:
        if not active_dates(item, instant) or exclusion(item):
            continue
        flyer = choices.setdefault(
            item["source_flyer_id"],
            dict(
                id=item["source_flyer_id"],
                merchant=item["merchant"],
                name="Grocery flyer",
                logoUrl=logos.get(item["merchant"]),
                validFrom=item["flyer_from"],
                validTo=item["flyer_to"],
                recent=False,
                offersByCategory={},
            ),
        )
        key = item["analysis_category"]
        flyer["offersByCategory"][key] = flyer["offersByCategory"].get(key, 0) + 1
    latest_fetch = None
    if config.flyer.exists():
        with readonly(config.flyer) as db:
            columns = {row["name"] for row in db.execute("PRAGMA table_info(flyers)")}
            tables = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "fetch_runs" in tables:
                row = db.execute(
                    "SELECT id FROM fetch_runs WHERE flyers_fetched>0 ORDER BY id DESC LIMIT 1"
                ).fetchone()
                latest_fetch = str(row["id"]) if row else None
            fields = [name for name in ["source_flyer_id", "name", "last_seen_run_id"] if name in columns]
            for row in db.execute("SELECT " + ",".join(fields) + " FROM flyers"):
                data = dict(row)
                flyer = choices.get(data["source_flyer_id"])
                if flyer:
                    flyer["name"] = data.get("name") or "Grocery flyer"
                    flyer["recent"] = (
                        latest_fetch is not None and str(data.get("last_seen_run_id")) == latest_fetch
                    )
    root = config.state / "enrichment"
    snapshot = read_json(root / "latest.json", {}).get("snapshot", "")
    report = {}
    items = []
    if isinstance(snapshot, str) and re.fullmatch(r"[a-f0-9]{64}", snapshot):
        directory = root / snapshot
        report = read_json(directory / "report.json", {})
        item_dir = directory / "items"
        items = (
            [
                read_json(file, {})
                for file in sorted(item_dir.glob("*.json"))
                if re.fullmatch(r"[a-f0-9]{64}\.json", file.name)
            ]
            if item_dir.exists()
            else report.get("items", [])
        )
    source = {item["item_id"]: item for item in inventory}
    details = read_json(config.state / "product-details.json", {}).get("offers", {})
    results = []
    seen = set()
    for item in [*items, *report.get("skipped", [])]:
        identifier = item.get("item_id")
        if type(identifier) is not int or identifier in seen:
            continue
        seen.add(identifier)
        original = source.get(identifier, {})
        entry = details.get(identity(original), {}) if original else {}
        corrected_name = (
            entry.get("manual", {}).get("name") or entry.get("ai", {}).get("name")
            if original and entry.get("source_hash") == original.get("content_hash")
            else None
        )
        status = item.get("status", "skipped")
        results.append(
            dict(
                item_id=identifier,
                name=corrected_name or item.get("name", "Offer"),
                merchant=item.get("merchant", "Store"),
                category=item.get("category", original.get("analysis_category", "uncategorized")),
                status=status
                if status in {"checks_passed", "needs_review", "failed", "skipped"}
                else "needs_review",
                at=item.get("processed_at", item.get("extracted_at")),
                phase=item.get("phase"),
                reason=item.get("reason"),
                code=item.get("code"),
                recovery={"scope": "weekly", "snapshot": snapshot}
                if item.get("fingerprint") == original.get("fingerprint")
                and (
                    status in {"failed", "needs_review"}
                    or bool(item.get("clarification", {}).get("revision"))
                )
                else None,
            )
        )
    return dict(
        week=week,
        eligible=len(eligible),
        stored=len(inventory),
        excluded=excluded,
        stores=[
            dict(name=name, logoUrl=logos.get(name), offers=sum(it["merchant"] == name for it in eligible))
            for name in sorted({it["merchant"] for it in eligible})
        ],
        flyers=len({it["source_flyer_id"] for it in eligible}),
        categories=sorted({it["analysis_category"] for it in eligible}),
        selectableFlyers=sorted(
            choices.values(),
            key=lambda flyer: (not flyer["recent"], flyer["merchant"], flyer["validFrom"], flyer["id"]),
        ),
        latestFetch=latest_fetch,
        results=results,
        resultWeek=report.get("week"),
        resultProgress={
            key: value
            for key, value in report.get("progress", {}).items()
            if key
            in {
                "week",
                "total",
                "completed",
                "checked",
                "flagged",
                "errors",
                "cache_hits",
                "elapsed_seconds",
                "remaining_seconds",
                "skipped_count",
            }
        },
    )


if __name__ == "__main__":
    print(json.dumps(overview(Config.env()), ensure_ascii=False))
