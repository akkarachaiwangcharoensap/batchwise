"""Offline maintenance tests. Only temporary copies of source fixtures are changed."""

import json
import sqlite3

import pytest

import flyer_ingest
from tests.setup_fixture import build


@pytest.fixture
def source(tmp_path):
    build(tmp_path)
    db = tmp_path / "flyers.db"
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    # Build one exact pair while keeping the different source IDs and evidence.
    cols = [r[1] for r in conn.execute("PRAGMA table_info(items)") if r[1] not in {"id", "source_item_id"}]
    conn.execute("DELETE FROM items WHERE id>2")
    conn.execute(
        "UPDATE items SET item_url='https://example.test/offer',raw_json=? WHERE id=1",
        (json.dumps({"id": "1", "name": "Apples", "price": 2}),),
    )
    conn.execute(
        f"UPDATE items SET ({','.join(cols)})=(SELECT {','.join(cols)} FROM items WHERE id=1) WHERE id=2"
    )
    conn.execute(
        "UPDATE items SET raw_json=? WHERE id=2", (json.dumps({"id": "2", "name": "Apples", "price": 2}),)
    )
    conn.commit()
    conn.close()
    return db, tmp_path / "backups"


def count(db):
    with sqlite3.connect(db) as conn:
        return conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]


def test_preview_is_readonly_apply_keeps_oldest_and_backup(source):
    db, backups = source
    before = db.read_bytes()
    preview = flyer_ingest.cleanup_data(str(db), backups)
    assert preview["duplicates"] == 1
    assert db.read_bytes() == before
    assert not backups.exists()
    result = flyer_ingest.cleanup_data(str(db), backups, expected=preview["fingerprint"])
    assert result["removed"] and result["backupCreated"]
    assert count(db) == 1
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT id FROM items").fetchone()[0] == 1
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()
    assert count(next(backups.glob("*.db"))) == 2
    assert flyer_ingest.cleanup_data(str(db), backups)["duplicates"] == 0


def test_stale_preview_rejected_and_changes_preserved(source):
    db, backups = source
    preview = flyer_ingest.cleanup_data(str(db), backups)
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE items SET price=3 WHERE id=2")
    with pytest.raises(ValueError, match="Data changed"):
        flyer_ingest.cleanup_data(str(db), backups, expected=preview["fingerprint"])
    assert count(db) == 2
    assert not backups.exists()


@pytest.mark.parametrize(
    "column,value",
    [
        ("price", 5),
        ("brand", "Other brand"),
        ("post_price_text", "Members only"),
        ("calc_basis", "2 kg"),
        ("image_url", "other.jpg"),
        ("item_url", "other-offer"),
        ("valid_to", "2099-12-01"),
        ("raw_json", '{"unknown_condition":true}'),
    ],
)
def test_different_source_facts_are_not_duplicates(source, column, value):
    db, backups = source
    with sqlite3.connect(db) as conn:
        conn.execute(f"UPDATE items SET {column}=? WHERE id=2", (value,))
    assert flyer_ingest.cleanup_data(str(db), backups)["duplicates"] == 0


def test_shared_corrections_protect_whole_duplicate_group(source):
    db, backups = source
    with sqlite3.connect(db) as conn:
        identity = conn.execute(
            "SELECT f.source_flyer_id,i.source_item_id FROM items i JOIN flyers f ON f.id=i.flyer_id WHERE i.id=2"
        ).fetchone()
    assert flyer_ingest.cleanup_data(str(db), backups, protected={tuple(identity)})["duplicates"] == 0


def test_expiry_is_optional_and_keeps_future_item_overrides(source):
    db, backups = source
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE flyers SET valid_to='2000-01-01'")
        conn.execute("UPDATE items SET valid_to='2000-01-01'")
    assert flyer_ingest.cleanup_data(str(db), backups)["expiredFlyers"] == 0
    preview = flyer_ingest.cleanup_data(str(db), backups, expired_days=90)
    assert preview["expiredFlyers"] >= 1
    assert preview["expiredItems"] == 2
    assert preview["duplicates"] == 0
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE items SET valid_to='2099-01-01' WHERE id=2")
    assert flyer_ingest.cleanup_data(str(db), backups, expired_days=90)["expiredItems"] == 0


def test_expired_apply_is_atomic_and_retains_history(source):
    db, backups = source
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE flyers SET valid_to='2000-01-01'")
        conn.execute("UPDATE items SET valid_to='2000-01-01'")
        history = conn.execute("SELECT COUNT(*) FROM fetch_runs").fetchone()[0]
    preview = flyer_ingest.cleanup_data(str(db), backups, expired_days=30)
    flyer_ingest.cleanup_data(str(db), backups, expired_days=30, expected=preview["fingerprint"])
    assert count(db) == 0
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT COUNT(*) FROM fetch_runs").fetchone()[0] == history
        assert not conn.execute("PRAGMA foreign_key_check").fetchall()


def test_backup_failure_leaves_data_unchanged(source):
    db, backups = source
    preview = flyer_ingest.cleanup_data(str(db), backups)
    backups.write_text("not a directory")
    with pytest.raises(FileExistsError):
        flyer_ingest.cleanup_data(str(db), backups, expected=preview["fingerprint"])
    assert count(db) == 2


def test_ingest_lock_prevents_overlapping_cleanup(source):
    db, backups = source
    with flyer_ingest.single_instance(str(db)):
        with pytest.raises(flyer_ingest.AlreadyRunning):
            flyer_ingest.cleanup_data(str(db), backups)


def test_delete_failure_rolls_back_all_changes(source):
    db, backups = source
    with sqlite3.connect(db) as conn:
        conn.execute(
            "CREATE TRIGGER refuse_delete BEFORE DELETE ON items BEGIN SELECT RAISE(ABORT,'test failure'); END"
        )
    preview = flyer_ingest.cleanup_data(str(db), backups)
    with pytest.raises(sqlite3.IntegrityError):
        flyer_ingest.cleanup_data(str(db), backups, expected=preview["fingerprint"])
    assert count(db) == 2
    assert count(next(backups.glob("*.db"))) == 2


def test_different_flyers_and_unknown_dates_are_kept(source):
    db, backups = source
    with sqlite3.connect(db) as conn:
        conn.row_factory = sqlite3.Row
        row = dict(conn.execute("SELECT * FROM flyers LIMIT 1").fetchone())
        row.pop("id")
        row["source_flyer_id"] = "different-period"
        columns = ",".join(row)
        marks = ",".join("?" for _ in row)
        new_id = conn.execute(
            f"INSERT INTO flyers ({columns}) VALUES ({marks})", tuple(row.values())
        ).lastrowid
        conn.execute("UPDATE items SET flyer_id=?,valid_to=NULL WHERE id=2", (new_id,))
        conn.execute("UPDATE flyers SET valid_to=NULL WHERE id=?", (new_id,))
    preview = flyer_ingest.cleanup_data(str(db), backups, expired_days=30)
    assert preview["duplicates"] == 0
    assert preview["expiredItems"] == 0
