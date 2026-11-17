"""Read-only source connections and validated atomic publication."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import errno
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from typing import Iterator, Any


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def digest(value: object) -> str:
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, default=str, ensure_ascii=False).encode()
    ).hexdigest()


@contextmanager
def readonly(path: Path) -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only=ON")
    conn.execute("PRAGMA busy_timeout=5000")
    try:
        yield conn
    finally:
        conn.close()


def atomic_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            json.dump(value, out, ensure_ascii=False)
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


@contextmanager
def lock(path: Path, blocking: bool = True) -> Iterator[None]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as handle:
        if os.name == "nt":
            import msvcrt

            if handle.seek(0, 2) == 0:
                handle.write(b"\0")
                handle.flush()
            while True:
                handle.seek(0)
                try:
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError as error:
                    if error.errno not in {errno.EACCES, errno.EAGAIN, errno.EDEADLK}:
                        raise
                    if not blocking:
                        raise BlockingIOError(errno.EAGAIN, "Pipeline lock is held") from error
                    time.sleep(0.05)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        try:
            yield
        finally:
            if os.name == "nt":
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle, fcntl.LOCK_UN)


@contextmanager
def staging(destination: Path, preserve: bool = True) -> Iterator[sqlite3.Connection]:
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=destination.parent, prefix=destination.name + ".", suffix=".tmp")
    os.close(fd)
    temp = Path(name)
    conn = sqlite3.connect(temp)
    conn.row_factory = sqlite3.Row
    try:
        if preserve and destination.exists():
            with readonly(destination) as previous:
                previous.backup(conn)
        conn.execute("PRAGMA journal_mode=DELETE")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=5000")
        yield conn
        conn.commit()
        if (
            conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
            or conn.execute("PRAGMA foreign_key_check").fetchall()
        ):
            raise ValueError("Database integrity validation failed")
        conn.close()
        # The old published DB is immutable; backup also remains valid when the app has it open.
        if destination.exists():
            with readonly(destination) as previous:
                rollback = sqlite3.connect(str(destination) + ".previous.tmp")
                try:
                    previous.backup(rollback)
                finally:
                    rollback.close()
            os.replace(str(destination) + ".previous.tmp", str(destination) + ".previous")
        with temp.open("rb") as handle:
            os.fsync(handle.fileno())
        os.replace(temp, destination)
    finally:
        conn.close()
        temp.unlink(missing_ok=True)


def migrate(conn: sqlite3.Connection, directory: Path) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)"
    )
    for file in sorted(directory.glob("*.sql")):
        version = int(file.stem.split("_")[0])
        checksum = hashlib.sha256(file.read_bytes()).hexdigest()
        old = conn.execute("SELECT checksum FROM schema_migrations WHERE version=?", (version,)).fetchone()
        if old and old[0] != checksum:
            raise ValueError(f"Migration {version} checksum changed")
        if not old:
            conn.executescript(file.read_text())
            conn.execute("INSERT INTO schema_migrations VALUES(?,?,?)", (version, checksum, now()))


def cleanup_backup(source: Path, directory: Path, label: str) -> Path:
    """Durable pre-removal snapshot; caller holds the dataset's writer lock."""
    import uuid

    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = directory / f"{label}-{uuid.uuid4()}.db"
    path.touch(mode=0o600, exist_ok=False)
    with readonly(source) as previous:
        backup = sqlite3.connect(path)
        try:
            previous.backup(backup)
            if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("Backup validation failed.")
        finally:
            backup.close()
    with path.open("rb") as handle:
        os.fsync(handle.fileno())
    return path


def database_bytes(path: Path) -> int:
    """Live database and WAL bytes, matching the Settings storage breakdown."""
    total = path.stat().st_size
    try:
        total += Path(str(path) + "-wal").stat().st_size
    except FileNotFoundError:
        pass
    return total


def compact_connection(conn: sqlite3.Connection) -> bool:
    """Run outside a transaction. False means WAL readers delayed truncation."""
    wal = conn.execute("PRAGMA journal_mode").fetchone()[0].lower() == "wal"
    if wal and conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] != 0:
        return False
    conn.execute("VACUUM")
    return not wal or conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0


def compact_live(conn: sqlite3.Connection, path: Path, before: int | None = None) -> dict:
    """Deletion may already be committed: report compaction failures honestly."""
    before = database_bytes(path) if before is None else before
    warning = None
    try:
        compacted = compact_connection(conn)
        if not compacted:
            warning = "Storage cleanup is waiting for an open database reader."
    except sqlite3.Error:
        compacted = False
        warning = "Storage cleanup could not finish."
    after = database_bytes(path)
    return {
        "compacted": compacted,
        "storageBefore": before,
        "storageAfter": after,
        "reclaimedBytes": max(0, before - after),
        "storageWarning": warning,
    }


def dataset_fingerprint(conn: sqlite3.Connection, tables: dict[str, str]) -> tuple[str, dict[str, int]]:
    """Stream a complete dataset preview using fixed, source-owned table names."""
    fingerprint = hashlib.sha256()
    counts = {}
    for table, ordering in tables.items():
        fingerprint.update(table.encode())
        counts[table] = 0
        for row in conn.execute(f"SELECT * FROM {table} ORDER BY {ordering}"):
            fingerprint.update(json.dumps(dict(row), sort_keys=True, default=str).encode() + b"\n")
            counts[table] += 1
    return fingerprint.hexdigest(), counts
