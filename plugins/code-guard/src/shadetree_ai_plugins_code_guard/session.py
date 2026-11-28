"""Per-session record of files edited this turn (PostToolUse writes, Stop reads).

Append-only: each touched path is its own small file,
`<home>/state/sessions/<session id>/<sha1 of path>.json`, so parallel hooks never
read-modify-write a shared record.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import time
from pathlib import Path

from .home import data_dir, write_json_atomic

_MAX_AGE_S = 7 * 24 * 3600


def sessions_dir() -> Path:
    """`<plugin home>/state/sessions`, created if needed."""
    d = data_dir("state") / "sessions"
    d.mkdir(exist_ok=True)
    return d


def _dir(session_id: str) -> Path:
    # No dots: an id such as ".." must never name a directory outside sessions_dir().
    return sessions_dir() / re.sub(r"[^A-Za-z0-9_-]", "_", session_id or "default")


def touch(session_id: str, file_path: str) -> None:
    name = hashlib.sha1(file_path.encode(), usedforsecurity=False).hexdigest() + ".json"
    record = _dir(session_id) / name
    if not record.exists():  # first touch wins, so pop() keeps first-edit order
        write_json_atomic(record, {"path": file_path, "updated": time.time()})


def pop(session_id: str) -> list[str]:
    """Return and clear this session's touched files, in first-edit order."""
    d = _dir(session_id)
    found: list[tuple[float, str]] = []
    for record in d.glob("*.json"):  # in-flight temp files are `.<name>.tmp`, skipped
        try:
            data = json.loads(record.read_text(encoding="utf-8"))
            found.append((float(data["updated"]), str(data["path"])))
        except (OSError, ValueError, KeyError, TypeError):
            pass
        try:
            record.unlink()
        except OSError:
            pass
    try:
        d.rmdir()
    except OSError:
        pass  # missing, or a parallel edit just added a record for the next turn
    return [path for _, path in sorted(found)]


def prune(now: float | None = None) -> None:
    """Drop session dirs (and any pre-0.2 flat files) untouched for a week."""
    cutoff = (now or time.time()) - _MAX_AGE_S
    for entry in sessions_dir().iterdir():
        try:
            if entry.stat().st_mtime >= cutoff:
                continue
            if entry.is_dir():
                shutil.rmtree(entry)
            else:
                entry.unlink()
        except OSError:
            pass
