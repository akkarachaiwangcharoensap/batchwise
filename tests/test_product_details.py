from contextlib import closing
from copy import deepcopy
import sqlite3

import pytest

import flyer_ingest
from grocery_pipeline.categories import CategoryConflict
from grocery_pipeline.common.db import read_json
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.application import candidates
from grocery_pipeline.enrichment.history import identity
from grocery_pipeline.product_details import apply_analysis, edit, source_row, storage
from grocery_pipeline.prices import update_price
from tests.test_enrichment_capture import fake_browser
from tests.test_enrichment_weekly import hybrid


def verified_offer():
    return {
        "item_id": 21,
        "name": "Apples",
        "price": None,
        "source_item_id": "101",
        "source_flyer_id": "901",
        "evidence": {
            "source": "flipp_item_popup",
            "title": "Apples",
            "source_item_id": "101",
            "source_flyer_id": "901",
            "description": "115 g",
            "price": "4.99",
        },
    }


def model():
    return dict(
        product="Apples", category="produce", price_text="$4.99", quantity_text="115 g", conditions=[]
    )


def test_application_validates_price_package_rate_and_localized_decimals():
    offer, fields = verified_offer(), model()
    changes, reasons, review = candidates(offer, fields, "Apples\n115 g\n$4.99")
    assert changes["price"] == 4.99 and changes["quantity"] == {
        "text": "115 g",
        "mode": "package",
        "unit": "per_100g",
        "divisor": 1.15,
    }
    assert reasons.keys() == changes.keys() and not review
    offer["evidence"].update(description="", priceText="/lb", price="0.99")
    fields.update(price_text="99¢/lb", quantity_text="/lb")
    changes, _, review = candidates(offer, fields, "Apples\n99¢/lb")
    assert changes["price"] == 0.99 and changes["quantity"]["mode"] == "rate" and not review
    offer["evidence"].update(description="1,5 kg", priceText=None, price="4.99")
    fields.update(price_text="4,99 $", quantity_text="1,5 kg")
    changes, _, review = candidates(offer, fields, "Apples\n1,5 kg\n4,99 $")
    assert changes["quantity"]["divisor"] == 15 and not review


def test_verified_savings_line_distinguishes_original_price_from_offer_price():
    offer = verified_offer()
    offer["price"] = 4.99
    offer["evidence"]["text"] = "Apples\n499\n599You save100(16% off)\n115 g"
    text = "Apples\n$4.99\n$5.99 You save $1.00 (16% off)\n115 g"
    changes, _, review = candidates(offer, model(), text)
    assert set(changes) == {"description", "quantity", "price"} and not review
    assert set(candidates(offer, model(), text.replace("$1.00", "$2.00"))[0]) == {"description"}
    assert set(candidates(offer, model(), text + "\nLimit 2")[0]) == {"description"}


@pytest.mark.parametrize(
    "text",
    [
        "Apples\n115 g\n$4.99\n$6.99",
        "Apples\n115 g\n$4.99\nMember price",
        "Apples\n115 g\n$4.99\n2 for $4.99",
        "Apples\n115 g\n$4.99\nLimite 2",
        "Pineapples\n115 g\n$4.99",
    ],
)
def test_application_rejects_ambiguous_prices_conditions_and_wrong_ocr_title(text):
    changes, _, review = candidates(verified_offer(), model(), text)
    assert not changes.keys() & {"price", "quantity"} and review


@pytest.mark.parametrize("description", ["100–115 g", "2 x 115 g", "115 g / 140 g", "entre 100 g et 115 g"])
def test_application_keeps_ambiguous_quantities_in_review(description):
    offer = verified_offer()
    offer["price"] = 4.99
    offer["evidence"]["description"] = description
    changes, _, review = candidates(offer, model(), f"Apples\n{description}\n$4.99")
    assert set(changes) == {"description", "price"} and review == [
        "Package size or pricing unit needs confirmation."
    ]


def build_offer(config):
    with closing(flyer_ingest.connect(str(config.flyer))) as conn:
        from datetime import datetime, timedelta, timezone

        clock = datetime.now(timezone.utc)
        timestamp = (clock - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(1,?,?, 'ok')",
            (timestamp, timestamp),
        )
        flyer = dict(
            source_flyer_id="901",
            merchant="Market",
            source_merchant_id="market",
            logo_url=None,
            name="Market flyer",
            categories=["Groceries"],
            valid_from=timestamp,
            valid_to=(clock + timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S"),
            flyer_url="https://flipp.com/en-ca/flyer/901",
            link_source="constructed",
            raw_json="{}",
        )
        flyer_id = flyer_ingest.upsert_flyer(conn, flyer, 1)
        item = flyer_ingest.build_item(
            {"id": "101", "name": "Apples", "description": "115 g", "valid_from": timestamp},
            flyer,
            "ottawa-on",
            "K1N7K8",
        )
        assert item["price"] is None and item["category"] == "produce"
        flyer_ingest.sync_items(conn, flyer_id, [item], 1)
        conn.commit()
    row = source_row(config, 1)
    return {
        "id": 1,
        "key": row["key"],
        "price_key": row["price_key"],
        "source_hash": row["content_hash"],
    }


def test_item_analysis_applies_corroborated_fields_and_records_history(config, monkeypatch, tmp_path):
    key = build_offer(config)
    fake_browser(monkeypatch)
    hybrid(monkeypatch)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    original = weekly.capture

    def capture(*args, **kwargs):
        manifest = original(*args, **kwargs)
        for item in manifest["items"]:
            item["evidence"].update(verified_offer()["evidence"])
        return manifest

    monkeypatch.setattr(weekly, "capture", capture)
    text = "Apples\n115 g\n$4.99"
    monkeypatch.setattr(weekly, "ocr", lambda *args: {"text": text, "pages": [text]})
    monkeypatch.setattr(weekly, "text_extract", lambda *args: {"status": "extracted", "fields": model()})
    before = config.flyer.read_bytes()
    offer = weekly.source_inventory(config.flyer, [1])[0]
    run = weekly.run_weekly(config, item_id=1, item_key=identity(offer))
    assert run["enrichment_status"] == "done"
    entry = read_json(storage(config))["offers"][key["key"]]
    assert entry["ai"]["price"] == 4.99 and entry["ai"]["quantity"]["text"] == "115 g"
    assert [
        (change["field"], change["before"], change["after"]) for change in entry["history"][0]["changes"]
    ] == [("quantity", None, "115 g"), ("price", None, 4.99)]
    report = next((config.state / "enrichment" / "item-runs" / "1").glob("*/items/*.json"))
    summary = read_json(report)["application"]
    assert len(summary["changes"]) == 2 and not summary["review"]
    assert config.flyer.read_bytes() == before


def test_manual_precedence_revision_and_snapshot_deletion(config, tmp_path, monkeypatch):
    source = build_offer(config)
    price_file = tmp_path / "prices.json"
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(price_file))
    offer = weekly.source_inventory(config.flyer, [1])[0]
    offer["evidence"] = verified_offer()["evidence"]
    original = config.flyer.read_bytes()

    def entry():
        return read_json(storage(config))["offers"][source["key"]]

    def save(revision, fields):
        return edit(config, {**source, "action": "edit", "revision": revision, "fields": fields})

    details = {"name": "Red apples", "quantity": {"text": "120 g", "mode": "package"}}
    assert save("", details)["changed"]
    assert not save("", details)["changed"]
    first = deepcopy(entry())
    with pytest.raises(CategoryConflict):
        save("", {"brand": "Farm"})
    with pytest.raises(ValueError):
        save(first["revision"], {"quantity": {"text": "2 x 100 g", "mode": "package"}})
    update_price(
        config.flyer, price_file, {"id": 1, "key": source["price_key"], "price": 5, "expected": None}
    )
    updates, reasons, _ = candidates(offer, model(), "Apples\n115 g\n$4.99")
    result = apply_analysis(config, offer, {"extracted_at": first["history"][0]["at"]}, updates, reasons)
    assert not result["changes"] and len(result["review"]) == 2
    assert first == entry()
    assert save(first["revision"], {"brand": "Farm"})["changed"]
    edit(config, {**source, "action": "clear", "through": first["history"][0]["at"]})
    latest = entry()
    assert len(latest["history"]) == 1 and latest["history"][0]["changes"][0]["field"] == "brand"
    edit(config, {**source, "action": "delete", "event_id": latest["history"][0]["id"]})
    assert entry()["history"] == [] and entry()["manual"]["name"] == "Red apples"
    assert config.flyer.read_bytes() == original
    with sqlite3.connect(config.flyer) as conn:
        conn.execute("UPDATE items SET price=5 WHERE id=1")
    with pytest.raises(CategoryConflict):
        save(latest["revision"], {"name": "Old offer"})


def test_override_and_reset_are_logged_when_the_displayed_name_is_equal(config):
    source = build_offer(config)
    request = {**source, "action": "edit"}
    first = edit(config, {**request, "revision": "", "fields": {"name": "Apples"}})
    assert first["changed"]
    stored = read_json(storage(config))["offers"][source["key"]]
    assert stored["history"][0]["changes"] == [
        {
            "field": "name_source",
            "before": "Original flyer",
            "after": "Manual override",
        }
    ]
    edit(config, {**request, "revision": stored["revision"], "fields": {"name": None}})
    stored = read_json(storage(config))["offers"][source["key"]]
    assert stored["history"][1]["changes"] == [
        {
            "field": "name_source",
            "before": "Manual override",
            "after": "Original flyer",
        }
    ]


def test_verified_analysis_replaces_a_populated_quantity_and_updates_reference(config, tmp_path, monkeypatch):
    build_offer(config)
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(tmp_path / "prices.json"))
    with sqlite3.connect(config.flyer) as conn:
        conn.execute(
            "UPDATE items SET price=4.99,calc_unit='per_100g',calc_unit_price=4.99,calc_basis=\"package size '100 g'\" WHERE id=1"
        )
    offer = weekly.source_inventory(config.flyer, [1])[0]
    offer["evidence"] = {**verified_offer()["evidence"], "description": "Grown in Canada\n115 g"}
    values, reasons, issues = candidates(offer, model(), "Apples\nGrown in Canada\n115 g\n$4.99")
    assert not issues

    def select(effective, original):
        assert effective["calc_basis"] == "package size '115 g'"
        assert original["calc_basis"] == "package size '100 g'"
        return {
            "product_id": "30",
            "series": "Apples, 115 grams",
            "generation": "catalog-v1",
            "unit": "per_100g",
            "category": "produce",
        }, {"product_id": "31", "series": "Apples, 100 grams"}

    result = {"extracted_at": "2026-11-18T12:00:00Z", "fields": model()}
    first = apply_analysis(config, offer, result, values, reasons, select)
    assert first["reference_status"] == "updated"
    assert {entry["field"] for entry in first["changes"]} == {"description", "quantity", "reference"}
    assert first["confirmed"] == ["price", "name"]
    second = apply_analysis(config, offer, result, values, reasons, select)
    assert second["reference_status"] == "confirmed" and not second["changes"]
    file = read_json(storage(config))
    entry = next(iter(file["offers"].values()))
    assert len(entry["history"]) == 1 and entry["reference"]["offer_revision"] == entry["revision"]


def test_changed_price_requires_a_fresh_capture_and_confirmed_terms():
    from datetime import datetime, timedelta, timezone

    offer = verified_offer()
    offer["price"] = 6.99
    clock = datetime.now(timezone.utc)
    offer["captured_at"] = clock.isoformat()
    offer["valid_to"] = (clock + timedelta(days=1)).isoformat()
    text = "Apples\n115 g\n$4.99"
    assert "price" not in candidates(offer, model(), text)[0]
    offer["evidence"]["conditions_complete"] = True
    assert candidates(offer, model(), text)[0]["price"] == 4.99
    assert "price" not in candidates(offer, model(), text + "\nMember price")[0]
    offer["captured_at"] = (clock - timedelta(days=2)).isoformat()
    assert "price" not in candidates(offer, model(), text)[0]


@pytest.mark.parametrize("newer_edit", [False, True])
def test_clarification_replaces_prior_manual_fields_and_preserves_later_edits(
    config, tmp_path, monkeypatch, newer_edit
):
    from grocery_pipeline.enrichment.clarification import resolve, merge_candidates
    from grocery_pipeline.enrichment.recovery import manual_context

    source = build_offer(config)
    price_file = tmp_path / "prices.json"
    monkeypatch.setenv("FLYER_PRICE_OVERRIDES", str(price_file))
    monkeypatch.setenv("FLYER_CATEGORY_OVERRIDES", str(tmp_path / "categories.json"))
    edit(
        config,
        {
            **source,
            "action": "edit",
            "revision": "",
            "fields": {
                "name": "Red apples",
                "quantity": {"text": "120 g", "mode": "package"},
                "brand": "Farm",
            },
        },
    )
    update_price(
        config.flyer,
        price_file,
        {
            "id": 1,
            "key": source["price_key"],
            "price": 5,
            "expected": None,
        },
    )
    item = weekly.source_inventory(config.flyer, [1])[0]
    draft = {
        "text": "Name: Organic apples\nPricing unit: lb\nPrice: $2.30",
        "manual": manual_context(config, item),
    }
    fields, updates, _ = resolve(model(), model(), draft)
    _, reasons, _ = merge_candidates({}, {}, [], updates)

    def entry():
        return read_json(storage(config))["offers"][source["key"]]

    if newer_edit:
        edit(
            config,
            {
                **source,
                "action": "edit",
                "revision": entry()["revision"],
                "fields": {
                    "quantity": {"text": "300 g", "mode": "package"},
                },
            },
        )
        update_price(
            config.flyer,
            price_file,
            {
                "id": 1,
                "key": source["price_key"],
                "price": 6,
                "expected": 5,
            },
        )
    result = {
        "extracted_at": "2026-12-07T13:00:00Z",
        "application_key": "clarified",
        "fields": fields,
        "clarified_updates": updates,
        "clarification": draft,
    }
    original = config.flyer.read_bytes()
    applied = apply_analysis(config, item, result, updates, reasons)
    assert entry()["ai"]["name"] == "Organic apples"
    assert entry()["manual"]["brand"] == "Farm"
    assert config.flyer.read_bytes() == original
    if newer_edit:
        assert entry()["manual"]["quantity"]["text"] == "300 g"
        assert "price" not in entry()["ai"]
        assert len(applied["review"]) == 2
        assert all("newer manual" in note for note in applied["review"])
    else:
        assert not applied["review"]
        assert entry()["ai"]["quantity"]["mode"] == "rate"
        assert entry()["ai"]["price"] == 2.3
        assert "quantity" not in entry()["manual"]
        assert entry()["replaced"]["price"]["price"] == 5
    saved = deepcopy(entry())
    assert apply_analysis(config, item, result, updates, reasons) == applied
    assert entry() == saved
    # Reprocessing the same clarification in a later run stays idempotent.
    next_result = {**result, "application_key": "later-run"}
    again = apply_analysis(config, item, next_result, updates, reasons)
    assert not again["changes"]
    assert entry()["history"] == saved["history"]
