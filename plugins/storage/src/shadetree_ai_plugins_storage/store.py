"""Document storage for every ShadeTree plugin home, under `~/.shadetree-ai-plugins/<plugin>/`.

The broker reads and writes JSON documents (`.json`) and JSON-lines logs (`.jsonl`) in
`config.json`, `state/`, `cache/` and `logs/`, and runs read-only SQL against SQLite files in
`db/`. Every write takes a per-plugin lock (`<home>/.storage.lock`), so a revision check and
the write that follows it are one step for every broker caller, across processes.

A revision (`rev`) is the first 16 hex digits of the file's SHA-256. Writes accept `if_rev`:
`None` writes unconditionally, `"absent"` only creates, and a rev only replaces that version.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import re
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from shadetree_ai_plugins_common import plugin_home, state_dir, write_text_atomic

ABSENT = "absent"
MAX_DOC_BYTES = 1024 * 1024
MAX_RECORDS = 1000
MAX_LIST = 500
MAX_ROWS = 1000
QUERY_SECONDS = 5.0
LOCK_NAME = ".storage.lock"
DOC_ROOTS = frozenset({"state", "cache", "logs"})
DB_SUFFIXES = (".sqlite3", ".sqlite", ".db")

_PLUGIN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_SEGMENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


class StorageError(ValueError):
    """A request the broker refuses: bad plugin name, bad path, invalid file, oversize data."""


# ------------------------------------------------------------------ names and paths


def check_plugin(plugin: str) -> str:
    if len(plugin) > 64 or not _PLUGIN.fullmatch(plugin):
        raise StorageError(f"plugin must be a kebab-case plugin name, got {plugin!r}")
    return plugin


def _segments(path: str) -> list[str]:
    parts = path.split("/")
    if not path or len(parts) > 8 or not all(_SEGMENT.fullmatch(p) for p in parts):
        raise StorageError(
            f"bad path {path!r}: use relative '/'-separated names of letters, digits, '.', '_' "
            "or '-', not starting with '.', at most 8 deep"
        )
    return parts


def _inside(home: Path, target: Path) -> Path:
    """Refuse a target that resolves outside the home (a symlink pointing elsewhere)."""
    if not target.resolve().is_relative_to(home.resolve()):
        raise StorageError(f"{target} resolves outside the plugin home")
    return target


def doc_path(plugin: str, path: str) -> Path:
    """The file for a document path: `config.json`, or a `.json`/`.jsonl` under state/cache/logs."""
    home = plugin_home(check_plugin(plugin))
    parts = _segments(path)
    if parts != ["config.json"]:
        if len(parts) < 2 or parts[0] not in DOC_ROOTS:
            raise StorageError(
                f"bad path {path!r}: documents are 'config.json' or live under "
                f"{', '.join(sorted(DOC_ROOTS))} (db/ is reached with storage_query)"
            )
        if not parts[-1].endswith((".json", ".jsonl")):
            raise StorageError(f"bad path {path!r}: a document ends in .json or .jsonl")
    return _inside(home, home.joinpath(*parts))


def db_path(plugin: str, db: str) -> Path:
    home = plugin_home(check_plugin(plugin))
    parts = _segments(db)
    if not parts[-1].endswith(DB_SUFFIXES):
        raise StorageError(f"bad db {db!r}: a database ends in {', '.join(DB_SUFFIXES)}")
    return _inside(home, home.joinpath("db", *parts))


def _is_jsonl(path: Path) -> bool:
    return path.suffix == ".jsonl"


def _require(path: Path, jsonl: bool, tool: str) -> None:
    if _is_jsonl(path) != jsonl:
        want = ".jsonl" if jsonl else ".json"
        raise StorageError(f"{tool} works on {want} files, not {path.name}")


# ------------------------------------------------------------------ revisions and locking


def rev_of(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()[:16]


def _read_raw(path: Path) -> bytes | None:
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


@contextmanager
def _locked(plugin: str) -> Iterator[Path]:
    """Hold the plugin's write lock; yields the (created) plugin home."""
    home = state_dir(plugin)
    with (home / LOCK_NAME).open("a") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            yield home
        finally:
            fcntl.flock(fh, fcntl.LOCK_UN)


def _conflict(if_rev: str | None, current: str | None) -> bool:
    if if_rev is None:
        return False
    if if_rev == ABSENT:
        return current is not None
    return if_rev != current


def _dump_doc(data: Any) -> str:
    text = json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
    if len(text.encode()) > MAX_DOC_BYTES:
        raise StorageError(f"document is over {MAX_DOC_BYTES} bytes once written")
    return text


def _parse_doc(path: Path, raw: bytes) -> Any:
    try:
        return json.loads(raw)
    except ValueError as exc:
        raise StorageError(
            f"{path} is not valid JSON ({exc}); fix it or remove it with storage_delete"
        ) from exc


def _parse_lines(raw: bytes) -> tuple[list[Any], list[int]]:
    records, bad = [], []
    for number, line in enumerate(raw.decode("utf-8", errors="replace").splitlines(), 1):
        if not line.strip():
            continue
        try:
            records.append(json.loads(line))
        except ValueError:
            bad.append(number)
    return records, bad


# ------------------------------------------------------------------ documents


def get(plugin: str, path: str, tail: int | None = None) -> dict[str, Any]:
    target = doc_path(plugin, path)
    raw = _read_raw(target)
    result: dict[str, Any] = {"path": path, "exists": raw is not None, "rev": None}
    if _is_jsonl(target):
        records, bad = _parse_lines(raw or b"")
        keep = min(tail or MAX_RECORDS, MAX_RECORDS)
        result.update(
            rev=rev_of(raw) if raw is not None else None,
            count=len(records),
            records=records[-keep:],
            truncated=len(records) > keep,
        )
        if bad:
            result["invalid_lines"] = bad
        return result
    if raw is not None:
        result.update(rev=rev_of(raw), data=_parse_doc(target, raw))
    else:
        result["data"] = None
    return result


def _current(target: Path) -> tuple[bytes | None, str | None]:
    raw = _read_raw(target)
    return raw, rev_of(raw) if raw is not None else None


def _conflict_result(path: str, target: Path, raw: bytes | None, rev: str | None) -> dict:
    out: dict[str, Any] = {"written": False, "conflict": True, "path": path, "rev": rev}
    if raw is not None and not _is_jsonl(target):
        try:
            out["data"] = json.loads(raw)
        except ValueError:
            out["data"] = None
    return out


def put(plugin: str, path: str, data: Any, if_rev: str | None = None) -> dict[str, Any]:
    target = doc_path(plugin, path)
    _require(target, jsonl=False, tool="storage_put")
    text = _dump_doc(data)
    with _locked(plugin):
        raw, rev = _current(target)
        if _conflict(if_rev, rev):
            return _conflict_result(path, target, raw, rev)
        write_text_atomic(target, text)
    return {"written": True, "path": path, "rev": rev_of(text.encode())}


def patch(
    plugin: str, path: str, changes: dict[str, Any], if_rev: str | None = None
) -> dict[str, Any]:
    """Shallow merge into a JSON object; a key set to null is removed."""
    target = doc_path(plugin, path)
    _require(target, jsonl=False, tool="storage_patch")
    with _locked(plugin):
        raw, rev = _current(target)
        if _conflict(if_rev, rev):
            return _conflict_result(path, target, raw, rev)
        base = {} if raw is None else _parse_doc(target, raw)
        if not isinstance(base, dict):
            raise StorageError(f"{path} holds a JSON {type(base).__name__}, not an object")
        merged = {**base, **changes}
        for key, value in changes.items():
            if value is None:
                merged.pop(key, None)
        text = _dump_doc(merged)
        write_text_atomic(target, text)
    return {"written": True, "path": path, "rev": rev_of(text.encode()), "data": merged}


def append(plugin: str, path: str, record: Any) -> dict[str, Any]:
    target = doc_path(plugin, path)
    _require(target, jsonl=True, tool="storage_append")
    line = json.dumps(record, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    if len(line.encode()) > MAX_DOC_BYTES:
        raise StorageError(f"record is over {MAX_DOC_BYTES} bytes")
    with _locked(plugin):
        target.parent.mkdir(parents=True, exist_ok=True)
        raw = _read_raw(target) or b""
        lead = "\n" if raw and not raw.endswith(b"\n") else ""
        with target.open("a", encoding="utf-8") as fh:
            fh.write(f"{lead}{line}\n")
        raw = target.read_bytes()
    return {"written": True, "path": path, "rev": rev_of(raw)}


def delete(plugin: str, path: str, if_rev: str | None = None) -> dict[str, Any]:
    target = doc_path(plugin, path)
    if if_rev == ABSENT:
        raise StorageError("if_rev 'absent' has no meaning for a delete")
    if not plugin_home(plugin).exists():
        return {"deleted": False, "path": path, "rev": None}
    with _locked(plugin):
        raw, rev = _current(target)
        if raw is None:
            return {"deleted": False, "path": path, "rev": None}
        if _conflict(if_rev, rev):
            return {**_conflict_result(path, target, raw, rev), "deleted": False}
        target.unlink()
    return {"deleted": True, "path": path}


def _kind(path: Path) -> str:
    if path.suffix in (".json", ".jsonl"):
        return path.suffix[1:]
    if path.name.endswith(DB_SUFFIXES):
        return "db"
    return "other"


def list_files(plugin: str, prefix: str = "", limit: int = 200) -> dict[str, Any]:
    home = plugin_home(check_plugin(plugin))
    if prefix:
        _segments(prefix.rstrip("/"))
    entries = []
    if home.is_dir():
        for file in home.rglob("*"):
            rel = file.relative_to(home).as_posix()
            if any(part.startswith(".") for part in rel.split("/")) or not file.is_file():
                continue
            if file.name.endswith(("-wal", "-shm", "-journal")) or not rel.startswith(prefix):
                continue
            st = file.stat()
            entries.append(
                {
                    "path": rel,
                    "kind": _kind(file),
                    "size": st.st_size,
                    "updated_at": datetime.fromtimestamp(st.st_mtime, UTC).isoformat(),
                }
            )
    entries.sort(key=lambda e: e["updated_at"], reverse=True)
    keep = max(1, min(limit, MAX_LIST))
    return {
        "plugin": plugin,
        "home": str(home),
        "exists": home.is_dir(),
        "files": entries[:keep],
        "truncated": len(entries) > keep,
    }


# ------------------------------------------------------------------ read-only SQL

_ALLOWED = {
    sqlite3.SQLITE_SELECT,
    sqlite3.SQLITE_READ,
    sqlite3.SQLITE_FUNCTION,
    sqlite3.SQLITE_PRAGMA,
    sqlite3.SQLITE_RECURSIVE,
}
_READ_PRAGMAS = frozenset(
    {
        "table_info",
        "table_xinfo",
        "table_list",
        "index_list",
        "index_info",
        "index_xinfo",
        "foreign_key_list",
        "database_list",
        "user_version",
        "schema_version",
        "journal_mode",
    }
)


_SETTABLE_PRAGMAS = frozenset({"user_version", "schema_version", "journal_mode"})


def _authorize(action: int, arg1: str | None, arg2: str | None, *_: Any) -> int:
    """Allow reads only: SELECT, and the schema pragmas without a value to set."""
    if action not in _ALLOWED:
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_PRAGMA:
        name = (arg1 or "").lower()
        if name not in _READ_PRAGMAS or (name in _SETTABLE_PRAGMAS and arg2 is not None):
            return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK


def _cell(value: Any) -> Any:
    return f"<blob {len(value)} bytes>" if isinstance(value, bytes) else value


def query(
    plugin: str, db: str, sql: str, params: list[Any] | None = None, limit: int = 200
) -> dict[str, Any]:
    target = db_path(plugin, db)
    if not target.is_file():
        raise StorageError(f"no database {db!r} in {target.parent}; storage_list shows db/ files")
    keep = max(1, min(limit, MAX_ROWS))
    conn = sqlite3.connect(f"{target.as_uri()}?mode=ro", uri=True, timeout=QUERY_SECONDS)
    try:
        conn.execute("PRAGMA query_only = ON")
        conn.set_authorizer(_authorize)
        deadline = time.monotonic() + QUERY_SECONDS
        conn.set_progress_handler(lambda: int(time.monotonic() > deadline), 10_000)
        try:
            cur = conn.execute(sql, params or [])
            rows = cur.fetchmany(keep + 1)
        except sqlite3.Error as exc:
            hint = " (ran past the time limit)" if time.monotonic() > deadline else ""
            raise StorageError(f"query failed: {exc}{hint}") from exc
        columns = [d[0] for d in cur.description or []]
    finally:
        conn.close()
    return {
        "columns": columns,
        "rows": [[_cell(v) for v in row] for row in rows[:keep]],
        "row_count": min(len(rows), keep),
        "truncated": len(rows) > keep,
    }
