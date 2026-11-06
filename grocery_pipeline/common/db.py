"""Read-only source connections and validated atomic publication."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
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
        with os.fdopen(fd, "w") as out:
            json.dump(value, out, ensure_ascii=False)
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


@contextmanager
def lock(path: Path, blocking: bool = True) -> Iterator[None]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
        try:
            yield
        finally:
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
