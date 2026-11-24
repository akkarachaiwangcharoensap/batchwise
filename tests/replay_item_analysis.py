"""Offline full-worker replay of the two reported capture/model failure shapes."""

from contextlib import contextmanager
from dataclasses import replace
import json
from pathlib import Path
import sqlite3
import sys
from unittest.mock import patch

from grocery_pipeline.common.config import Config
from grocery_pipeline.enrichment import weekly
from grocery_pipeline.enrichment.history import identity
from grocery_pipeline.matcher.persist import rebuild

CASES = json.loads((Path(__file__).parent / "fixtures/analysis-application.json").read_text())


def prepare(config):
    with sqlite3.connect(config.flyer) as db:
        for case in CASES:
            size = "package size '227 g'" if case["item_id"] == 2 else None
            db.execute(
                """UPDATE items SET name=?,price=?,price_display=?,description=NULL,
                   calc_unit=?,calc_unit_price=?,calc_basis=?,post_price_text=NULL,
                   content_hash=?,category='produce',category_confidence='high'
                   WHERE id=?""",
                (
                    case["title"],
                    case["price"],
                    f"${case['price']:.2f}",
                    "per_100g" if size else None,
                    0.6344 if size else None,
                    size,
                    f"reported-analysis-{case['item_id']}",
                    case["item_id"],
                ),
            )
    with sqlite3.connect(config.statscan) as db:
        columns = [row[1] for row in db.execute("PRAGMA table_info(products)")]
        product = dict(zip(columns, db.execute("SELECT * FROM products WHERE product_id='21'").fetchone()))
        product.update(
            product_id="38",
            display_name="Mushrooms",
            original_label="Mushrooms, 227 grams",
            source_unit="g",
            unit_quantity=2.27,
            normalized_tokens="mushrooms",
        )
        db.execute(
            f"INSERT INTO products({','.join(columns)}) VALUES({','.join('?' for _ in columns)})",
            list(product.values()),
        )
        columns = [row[1] for row in db.execute("PRAGMA table_info(prices)")]
        for row in db.execute("SELECT * FROM prices WHERE product_id='21'").fetchall():
            price = dict(zip(columns, row))
            price.update(product_id="38", value=2.54, canonical_price=2.54 / 2.27)
            db.execute(
                f"INSERT INTO prices({','.join(columns)}) VALUES({','.join('?' for _ in columns)})",
                list(price.values()),
            )
    rebuild(config)


def analyze(config, item_id):
    case = next(case for case in CASES if case["item_id"] == item_id)

    def capture(_database, _directory, **kwargs):
        items = []
        for row in kwargs["selected"]:
            items.append(
                {
                    **row,
                    "status": "captured",
                    "screenshot": "fixture.png",
                    "sha256": "a" * 64,
                    "evidence": {
                        "source": "flipp_item_popup",
                        "title": case["title"],
                        "source_item_id": row["source_item_id"],
                        "source_flyer_id": row["source_flyer_id"],
                        "description": case["description"],
                        "price": str(case["price"]),
                        "text": case["ocr"],
                        "conditions_complete": False,
                    },
                }
            )
        return {"status": "done", "items": items}

    @contextmanager
    def server(*args, **kwargs):
        yield (None, None, {"text_only": True})

    def classification(_server, title, names, expected):
        assert title == case["title"] and case["reference_family"] in names
        return {
            "status": "confirmed",
            "family": case["reference_family"],
            "series": expected["original_label"],
        }

    with (
        patch.object(weekly, "preflight", return_value={"ocr_assets": ["fixture"], "tesseract": "fixture"}),
        patch.object(weekly, "capture", capture),
        patch.object(weekly, "image_valid", return_value=True),
        patch.object(weekly, "ocr", return_value={"text": case["ocr"]}),
        patch.object(
            weekly, "text_extract", return_value={"status": "extracted", "fields": case["model_fields"]}
        ),
        patch.object(weekly, "vision_server", server),
        patch.object(weekly, "classify_reference", classification),
    ):
        item = weekly.source_inventory(config.flyer, [item_id])[0]
        return weekly.run_weekly(config, action="restart", item_id=item_id, item_key=identity(item))


if __name__ == "__main__":
    command, directory, *args = sys.argv[1:]
    root = Path(directory).resolve()
    config = replace(
        Config.env(),
        flyer=root / "flyers.db",
        statscan=root / "statscan.db",
        benchmark=root / "benchmark.db",
        state=root / "state",
        raw=root / "raw",
    )
    if command == "prepare":
        prepare(config)
    else:
        print(json.dumps(analyze(config, int(args[0]))))
