"""Build isolated offline source/benchmark DBs for API and browser tests."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import csv
import io
import sys
import zipfile
import flyer_ingest
from grocery_pipeline.common.config import Config
from grocery_pipeline.matcher.persist import rebuild
from grocery_pipeline.statscan.load import refresh


def build(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    # Tests can deliberately delete source rows. Start with fresh generated
    # databases so subsequent runs retain deterministic IDs and generations.
    for name in ("flyers.db", "statscan.db", "benchmark.db", "user.db"):
        for suffix in ("", "-wal", "-shm"):
            (directory / (name + suffix)).unlink(missing_ok=True)
    (directory / "state" / "product-details.json").unlink(missing_ok=True)
    cfg = Config(
        directory / "flyers.db",
        directory / "statscan.db",
        directory / "benchmark.db",
        directory / "raw",
        directory / "state",
        Path("data/curated/overrides.json").resolve(),
        "https://example.test/table.zip",
    )
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")
    end = (now + timedelta(days=10)).strftime("%Y-%m-%d %H:%M:%S")
    conn = flyer_ingest.connect(str(cfg.flyer))
    conn.execute(
        "INSERT INTO fetch_runs(id,started_at,finished_at,status) VALUES(1,?,?, 'ok') ON CONFLICT(id) DO NOTHING",
        (start, start),
    )
    flyer = {
        "source_flyer_id": "test",
        "merchant": "Fixture Store",
        "source_merchant_id": "fixture",
        "logo_url": None,
        "name": "Fixture flyer",
        "categories": ["Groceries"],
        "valid_from": start,
        "valid_to": end,
        "flyer_url": None,
        "link_source": "constructed",
        "raw_json": "{}",
    }
    fid = flyer_ingest.upsert_flyer(conn, flyer, 1)
    loc = flyer_ingest.upsert_location(conn, "K1N7K8", "ottawa-on")
    conn.execute("INSERT OR IGNORE INTO flyer_locations VALUES(?,?,?)", (fid, loc, start))
    items = [
        flyer_ingest.build_item(
            {"id": str(i), "name": "Apples 1 kg", "price": 2, "valid_from": start, "valid_to": end},
            flyer,
            "ottawa-on",
            "K1N7K8",
        )
        for i in range(350)
    ]
    flyer_ingest.sync_items(conn, fid, items, 1)
    conn.execute("UPDATE fetch_runs SET flyers_fetched=1,items_written=? WHERE id=1", (len(items),))
    conn.commit()
    conn.close()
    rows = list(csv.DictReader(Path("tests/fixtures/source.csv").open()))
    # Keep fixtures current without network access or dependence on a particular wall-clock month.
    for row in rows:
        row["REF_DATE"] = (
            now.replace(day=1) - timedelta(days=1 if row["REF_DATE"].endswith("09") else 32)
        ).strftime("%Y-%m")
    # Synthetic previous-year observations exercise all 12 months and a true missing-month gap.
    historical_year = min(int(row["REF_DATE"][:4]) for row in rows) - 1
    for template in rows[:2]:
        for month_number in range(1, 13):
            if template["GEO"] == "Ontario" and month_number == 5:
                continue
            rows.append(
                {
                    **template,
                    "REF_DATE": f"{historical_year}-{month_number:02d}",
                    "VALUE": f"{3 + month_number / 10:.2f}",
                    "STATUS": "",
                }
            )
    text = io.StringIO()
    writer = csv.DictWriter(text, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    archive = directory / "fixture.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("18100245.csv", text.getvalue())
        z.write("tests/fixtures/metadata.csv", "18100245_MetaData.csv")
    refresh(cfg, replay=archive)
    rebuild(cfg)


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve())
