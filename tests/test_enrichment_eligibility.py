import json
from pathlib import Path

import pytest
from grocery_pipeline.enrichment.eligibility import exclusion


@pytest.mark.parametrize(
    "offer",
    json.loads((Path(__file__).parent / "fixtures/capture-offers.json").read_text()),
    ids=lambda offer: offer["name"],
)
def test_eligibility_product_and_promotion_counterexamples(offer):
    assert (
        exclusion(
            {
                "name": offer["name"],
                "price": offer["currentPrice"],
                "display_type": offer["displayType"],
                "source_item_id": "123",
                "item_url": "https://flipp.com/en-ca/item/123-example?postal_code=K1N7K8",
            }
        )
        == offer["exclusion"]
    )
