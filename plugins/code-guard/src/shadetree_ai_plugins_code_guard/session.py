"""Per-session folders: files edited this turn (PostToolUse writes, Stop reads), plus outcomes'.

Append-only: each touched path is its own small file,
`<home>/state/sessions/<session id>/<sha1 of path>.json`, so parallel hooks never
read-modify-write a shared record. The same folder holds `outcomes`' `pending/` (findings shown
and not resolved yet) and `turn/` (this turn's events) subfolders.
"""

from __future__ import annotations

import hashlib
import re
import time
from pathlib import Path

from .home import data_dir, prune_stale, read_json, write_json_atomic


def sessions_dir() -> Path:
    """`<plugin home>/state/sessions`, created if needed."""
    d = data_dir("state") / "sessions"
    d.mkdir(exist_ok=True)
    return d


def safe_id(session_id: str) -> str:
    """The session id as a file name: no dots, so ".." never names a path outside its folder."""
    return re.sub(r"[^A-Za-z0-9_-]", "_", session_id or "default")


def session_dir(session_id: str) -> Path:
    return sessions_dir() / safe_id(session_id)


def path_digest(file_path: str) -> str:
    """The file-name stem for a per-path record: the sha1 of the path."""
    return hashlib.sha1(file_path.encode(), usedforsecurity=False).hexdigest()


def touch(session_id: str, file_path: str) -> None:
    record = session_dir(session_id) / f"{path_digest(file_path)}.json"
    if not record.exists():  # first touch wins, so pop() keeps first-edit order
        write_json_atomic(record, {"path": file_path, "updated": time.time()})


def pop(session_id: str) -> list[str]:
    """Return and clear this session's touched files, in first-edit order."""
    d = session_dir(session_id)
    found: list[tuple[float, str]] = []
    for record in d.glob("*.json"):  # in-flight temp files are `.<name>.tmp`, skipped
        data = read_json(record)
        try:
            found.append((float(data["updated"]), str(data["path"])))
        except (ValueError, KeyError, TypeError):
            pass
        try:
            record.unlink()
        except OSError:
            pass
    try:
        d.rmdir()
    except OSError:
        pass  # missing, still holds outcomes' pending/ or turn/, or a parallel edit just added one
    return [path for _, path in sorted(found)]


def prune(now: float | None = None) -> None:
    """Drop session dirs untouched for a week."""
    prune_stale((entry for entry in sessions_dir().iterdir() if entry.is_dir()), now)
