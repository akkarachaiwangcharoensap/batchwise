"""Evidence-gated corrections, never model guesses or source writes."""

from copy import deepcopy
import pytest
from grocery_pipeline.enrichment.extract import reconcile_fields, validate_evidence

TITLE = "AIL BIOLOGIQUE | ORGANIC GARLIC"
DATE = "Valid Nov 12, 2026 — Nov 18, 2026"
TEXT = f"metro\n{TITLE}\n$4.99\n{DATE}\nproduit du Québec, 115 g"
FIELDS = {
    "product": "metro",
    "category": "produce",
    "price_text": "$4.99",
    "quantity_text": "115 g",
    "conditions": [DATE, DATE],
}
ITEM = {
    "name": TITLE,
    "brand": None,
    "price": 4.99,
    "source_item_id": "123",
    "source_flyer_id": "456",
    "evidence": {
        "source": "flipp_item_popup",
        "title": TITLE,
        "source_item_id": "123",
        "source_flyer_id": "456",
        "text": TEXT,
    },
}


def test_real_garlic_shape_corrects_merchant_name_and_dates_with_preserved_model_input():
    original = deepcopy(FIELDS)
    fields, origins = reconcile_fields(FIELDS, TEXT, ITEM)
    assert fields["product"] == TITLE and fields["conditions"] == []
    assert fields["price_text"] == "$4.99" and fields["quantity_text"] == "115 g"
    assert fields["category"] == "produce"
    assert set(origins) == {"product", "conditions"}
    assert validate_evidence(fields, TEXT, ITEM) == []
    assert FIELDS == original


@pytest.mark.parametrize(
    "patch,text",
    [
        ({"evidence": {}}, TEXT),
        ({"evidence": {**ITEM["evidence"], "source_item_id": "999"}}, TEXT),
        ({"evidence": {**ITEM["evidence"], "source_flyer_id": "999"}}, TEXT),
        ({"evidence": {**ITEM["evidence"], "title": "Other product"}}, TEXT),
        ({}, "metro $4.99 produit du Québec 115 g"),
    ],
)
def test_cannot_repair_a_title_without_both_exact_source_identity_and_ocr(patch, text):
    fields, origins = reconcile_fields(FIELDS, text, {**ITEM, **patch})
    assert fields["product"] == "metro" and "product" not in origins


def test_date_cleanup_keeps_purchase_restrictions_and_unsupported_conditions():
    terms = [
        "Limit 2 until Nov 18, 2026",
        "Member price valid Nov 12, 2026",
        "Valid only when you buy 2 in 2026",
        "Valid Nov 20, 2099",
        DATE,
        "Limit 2 until Nov 18, 2026",
    ]
    text = TEXT + "\n" + "\n".join(terms[:3])
    fields, _ = reconcile_fields({**FIELDS, "conditions": terms}, text, ITEM)
    assert fields["conditions"] == terms[:4]


def test_whitespace_and_line_wrapping_are_corroborated_without_overriding_price_or_category():
    fields, _ = reconcile_fields(
        {**FIELDS, "category": "meat", "price_text": "$999"},
        TEXT.replace("ORGANIC GARLIC", "ORGANIC\nGARLIC"),
        ITEM,
    )
    assert fields["product"] == TITLE and fields["category"] == "meat" and fields["price_text"] == "$999"
    assert validate_evidence(fields, TEXT, ITEM)


def test_airtag_accents_and_specific_identity_override_the_wrong_model_category():
    title = "AIRTAG APPLE 2E GÉNÉRATION, PQT DE 4"
    text = "AIRTAG APPLE 2E GENERATION, PQT DE 4\n$99.00\nAPPLE AIR TAG\nMembres économisent 30$"
    item = {**ITEM, "name": title, "price": 99, "evidence": {**ITEM["evidence"], "title": title}}
    model = {
        "product": "Apple AirTag",
        "category": "personal_care",
        "price_text": "99.00",
        "quantity_text": "2E GENERATION, PQT DE 4",
        "conditions": ["Membres économisent 30$"],
    }
    original = deepcopy(model)
    fields, reasons = reconcile_fields(model, text, item)
    assert fields["product"] == title and fields["category"] == "general_merchandise"
    assert set(reasons) == {"product", "category"}
    issues = validate_evidence(fields, text, item)
    assert issues == ["Quantity lacks a supported explicit unit or contains ambiguous terms."]
    assert model == original
    # No source identity or absent OCR cannot repair a conflicting category.
    assert reconcile_fields(model, "Apple\n$99.00", item)[0] == original
    assert reconcile_fields(model, text, {**item, "source_item_id": "wrong"})[0] == original


def test_identity_reconciliation_keeps_word_boundaries():
    item = {**ITEM, "name": "Apple AirTag", "evidence": {**ITEM["evidence"], "title": "Apple AirTag"}}
    model = {**FIELDS, "category": "produce", "product": "Pineapple AirTags", "conditions": []}
    assert reconcile_fields(model, "Pineapple AirTags $4.99", item)[0] == model


def test_reference_family_restricts_model_output_and_checks_series(monkeypatch):
    import json
    from grocery_pipeline.enrichment import reference

    selected = {"display_name": "Potatoes", "original_label": "Potatoes, 4.54 kilograms"}
    for family, expected, status in [
        ("Potatoes", selected, "confirmed"),
        ("Potatoes", None, "review"),
        ("46", selected, "unavailable"),
        (None, selected, "abstained"),
    ]:

        def response(server, content, schema, name, timeout, max_tokens):
            assert name == "reference_family"
            assert schema["properties"]["family"]["enum"] == [None, "Potatoes"]
            assert "10 lb bagged russet potatoes" in content[0]["text"]
            return {"message": {"content": json.dumps({"family": family})}, "finish_reason": "stop"}, {}

        monkeypatch.setattr(reference, "chat_completion", response)
        assert (
            reference.classify_reference(None, "10 lb bagged russet potatoes", ["Potatoes"], expected)[
                "status"
            ]
            == status
        )


def test_recovers_a_pound_unit_only_with_verified_title_and_separate_weight():
    from grocery_pipeline.enrichment.application import candidates
    from grocery_pipeline.enrichment.extract import reconcile_fields, validate_evidence

    title = "10 lb bagged russet potatoes"
    item = {
        "name": title,
        "price": 3.94,
        "source_item_id": "1",
        "source_flyer_id": "2",
        "evidence": {
            "source": "flipp_item_popup",
            "title": title,
            "price": "3.94",
            "source_item_id": "1",
            "source_flyer_id": "2",
            "description": "Canada No. 1\n#1286624/18085801",
        },
    }
    model = {
        "product": "1286624",
        "category": "produce",
        "quantity_text": "10",
        "price_text": "$3.94",
        "conditions": [],
    }
    text = "10 Ib bagged russet potatoes\n\n$3.94\nSKU: 1286624\n\n10\n\nLB"
    fields, origins = reconcile_fields(model, text, item)
    assert fields["product"] == title and fields["quantity_text"] == "10 lb"
    assert set(origins) == {"product", "quantity_text"}
    assert not validate_evidence(fields, text, item)
    assert candidates(item, fields, text)[0]["quantity"]["text"] == "10 lb"
    assert reconcile_fields(model, text.rsplit("10", 1)[0] + "5\nLB", item)[0] == model
    assert reconcile_fields(model, text, {**item, "source_item_id": "3"})[0] == model
    assert model["product"] == "1286624" and model["quantity_text"] == "10"
