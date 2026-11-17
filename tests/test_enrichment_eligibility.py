import pytest
from grocery_pipeline.enrichment.eligibility import exclusion


@pytest.mark.parametrize(
    "title,price,kind,expected",
    [
        ("AVOCATS, PRODUIT DU MEXIQUE, MANGUES ROUGES OU KIWIS", 1, 1, None),
        ("Pommes 1 kg", None, 1, None),
        ("Blueberry Protein Muffins", None, 1, None),
        ("Ice Breakers Mints", 2, 1, None),
        ("Raise the bubbly bar", None, 7, "unpriced_annotation"),
        ("Bannière Produits d’ici", None, 5, "promotion_or_page_label"),
        ("Earn 20,000 PC Optimum points", 20, 1, "promotion_or_page_label"),
        ("Obtenez 5000 points", None, 1, "promotion_or_page_label"),
        ("Téléchargez notre application", None, 1, "promotion_or_page_label"),
        ("TOUS LES DÉTAILS", 2.19, 5, "promotion_or_page_label"),
        ("22", 22, 7, "promotion_or_page_label"),
        ("T-fal 20-Piece Ceramic Cookware Set", 139.99, 5, None),
    ],
)
def test_eligibility_product_and_promotion_counterexamples(title, price, kind, expected):
    assert (
        exclusion(
            {
                "name": title,
                "price": price,
                "display_type": kind,
                "source_item_id": "123",
                "item_url": "https://flipp.com/en-ca/item/123-example?postal_code=K1N7K8",
            }
        )
        == expected
    )
