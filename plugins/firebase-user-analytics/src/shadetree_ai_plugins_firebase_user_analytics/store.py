"""SQLite database ``state/users.sqlite3`` (mode 0600): cached users and their history.

Users are replaced per project on refresh; counts-only history is appended.

Tables: ``projects`` (cache age per alias), ``users`` + ``user_providers`` (replaced
wholesale on each refresh so deleted users vanish), ``snapshots`` (append-only counts).
"""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from shadetree_ai_plugins_common.storage import connect_sqlite

from . import registry

STALE_DAYS = 7

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
  alias TEXT PRIMARY KEY, project_id TEXT NOT NULL, fetched_at TEXT NOT NULL,
  user_count INTEGER NOT NULL, truncated INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS users (
  project TEXT NOT NULL, uid TEXT NOT NULL, email TEXT, email_domain TEXT, display_name TEXT,
  first_provider TEXT NOT NULL, created_at TEXT, last_login_at TEXT, last_refresh_at TEXT,
  disabled INTEGER NOT NULL, email_verified INTEGER NOT NULL, has_phone INTEGER NOT NULL,
  has_mfa INTEGER NOT NULL, is_anonymous INTEGER NOT NULL, PRIMARY KEY (project, uid));
CREATE INDEX IF NOT EXISTS users_domain ON users (project, email_domain);
CREATE TABLE IF NOT EXISTS user_providers (
  project TEXT NOT NULL, uid TEXT NOT NULL, provider TEXT NOT NULL, position INTEGER NOT NULL,
  PRIMARY KEY (project, uid, provider));
CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, taken_at TEXT NOT NULL,
  data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS snapshots_project ON snapshots (project, taken_at);
"""

USER_COLS = ("uid", "email", "email_domain", "display_name", "first_provider", "created_at",
             "last_login_at", "last_refresh_at", "disabled", "email_verified", "has_phone",
             "has_mfa", "is_anonymous")


def now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class Store:
    def __init__(self, path: Path | None = None):
        self.path = path or registry.db_path()
        created = not self.path.exists()
        if created:
            os.close(os.open(self.path, os.O_CREAT | os.O_WRONLY, 0o600))
        self.path.chmod(0o600)
        self.db = connect_sqlite(self.path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    def close(self) -> None:
        self.db.close()

    def meta(self, alias: str, now: datetime | None = None) -> dict | None:
        row = self.db.execute("SELECT * FROM projects WHERE alias=?", (alias,)).fetchone()
        if not row:
            return None
        age = (now or datetime.now(UTC)) - parse_iso(row["fetched_at"])
        return {"alias": alias, "projectId": row["project_id"], "fetchedAt": row["fetched_at"],
                "ageHours": round(age.total_seconds() / 3600, 1),
                "stale": age.days >= STALE_DAYS, "userCount": row["user_count"],
                "truncated": bool(row["truncated"])}

    def replace_users(self, alias: str, project_id: str, users: list[dict], truncated: bool,
                      snapshot_fn, fetched_at: str | None = None) -> int:
        """Swap in a freshly fetched user set atomically; returns the previous user count.

        ``snapshot_fn(db, alias)`` runs inside the same transaction, on the new data, and
        returns the counts-only dict appended to ``snapshots``.
        """
        fetched_at = fetched_at or now_iso()
        prev = self.db.execute("SELECT user_count FROM projects WHERE alias=?",
                               (alias,)).fetchone()
        with self.db:
            self.db.execute("DELETE FROM users WHERE project=?", (alias,))
            self.db.execute("DELETE FROM user_providers WHERE project=?", (alias,))
            self.db.executemany(
                f"INSERT OR REPLACE INTO users (project, {', '.join(USER_COLS)}) "
                f"VALUES (?, {', '.join('?' * len(USER_COLS))})",
                [(alias, *(u[c] for c in USER_COLS)) for u in users])
            self.db.executemany(
                "INSERT OR IGNORE INTO user_providers VALUES (?, ?, ?, ?)",
                [(alias, u["uid"], p, i) for u in users for i, p in enumerate(u["providers"])])
            self.db.execute(
                "INSERT OR REPLACE INTO projects VALUES (?, ?, ?, ?, ?)",
                (alias, project_id, fetched_at, len(users), int(truncated)))
            self.db.execute("INSERT INTO snapshots (project, taken_at, data) VALUES (?, ?, ?)",
                            (alias, fetched_at, json.dumps(snapshot_fn(self.db, alias))))
        return prev["user_count"] if prev else 0

    def forget(self, alias: str) -> None:
        with self.db:
            for table in ("users", "user_providers", "snapshots"):
                self.db.execute(f"DELETE FROM {table} WHERE project=?", (alias,))
            self.db.execute("DELETE FROM projects WHERE alias=?", (alias,))

    def history(self, alias: str, limit: int = 12) -> list[dict]:
        rows = self.db.execute(
            "SELECT taken_at, data FROM snapshots WHERE project=? ORDER BY taken_at DESC LIMIT ?",
            (alias, limit)).fetchall()
        return [{"takenAt": r["taken_at"], **json.loads(r["data"])} for r in rows]
