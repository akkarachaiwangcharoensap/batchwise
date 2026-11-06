from pathlib import Path
import csv
import io
import zipfile
import pytest
from grocery_pipeline.common.config import Config
from grocery_pipeline.statscan.parse import REQUIRED


@pytest.fixture
def config(tmp_path):
    return Config(
        tmp_path / "flyers.db",
        tmp_path / "statscan.db",
        tmp_path / "benchmark.db",
        tmp_path / "raw",
        tmp_path / "state",
        Path("data/curated/overrides.json").resolve(),
        "https://example.test/table.zip",
    )


@pytest.fixture
def archive(tmp_path):
    def build(value="2.50", month="2026-09", status="", extra=None):
        columns = sorted(REQUIRED)
        row = dict.fromkeys(columns, "")
        row.update(
            REF_DATE=month,
            GEO="Canada",
            DGUID="CA",
            Products="Apples, per kilogram",
            UOM="Dollars",
            UOM_ID="81",
            SCALAR_FACTOR="units",
            SCALAR_ID="0",
            VECTOR="v1",
            COORDINATE="11.21",
            VALUE=value,
            STATUS=status,
            DECIMALS="2",
        )
        if extra:
            row.update(extra)
        out = io.StringIO()
        writer = csv.DictWriter(out, fieldnames=columns)
        writer.writeheader()
        writer.writerow(row)
        target = tmp_path / (f"fixture-{value}-{month}-{status}.zip".replace("/", "-"))
        with zipfile.ZipFile(target, "w") as z:
            z.writestr("18100245.csv", out.getvalue())
            z.writestr(
                "18100245_MetaData.csv",
                '"Dimension ID","Member Name","Classification Code","Member ID","Parent Member ID",Terminated,"Member Notes"\n"2","Apples, per kilogram","","21","","","3"\n',
            )
        return target

    return build
