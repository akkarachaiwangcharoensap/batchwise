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
