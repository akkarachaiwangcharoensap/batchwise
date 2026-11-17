"""Conservative product-offer selection; shared policy with the capture browser."""

import json
import math
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit

POLICY = json.loads((Path(__file__).resolve().parents[2] / "data/curated/extraction-policy.json").read_text())
VERSION = POLICY["version"]


def exclusion(item):
    try:
        url = urlsplit(item.get("item_url") or "")
        source_id = str(item.get("source_item_id", ""))
        if (
            not re.fullmatch(r"\d+", source_id)
            or url.scheme != "https"
            or url.hostname not in {"flipp.com", "www.flipp.com"}
            or url.username
            or url.password
            or url.port
            or not re.fullmatch(r"/(?:en-ca|fr-ca)(?:/[^/]+)?/item/" + source_id + r"(?:-[^/]*)?/?", url.path)
        ):
            return "invalid_item_url"
    except ValueError:
        return "invalid_item_url"
    title = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", item.get("name") or "")).strip().lower()
    if not title or any(re.search(pattern, title, re.I) for pattern in POLICY["promotion_title_patterns"]):
        return "promotion_or_page_label"
    price = item.get("price")
    priced = type(price) in {int, float} and math.isfinite(price) and price > 0
    if item.get("display_type") in POLICY["unpriced_annotation_types"] and not priced:
        return "unpriced_annotation"
    return None
