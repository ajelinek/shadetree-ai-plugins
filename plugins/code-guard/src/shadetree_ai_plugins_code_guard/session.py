"""Per-session record of files edited this turn (PostToolUse writes, Stop reads)."""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path

_MAX_AGE_S = 7 * 24 * 3600


def state_dir() -> Path:
    override = os.environ.get("CODE_GUARD_STATE_DIR")
    base = Path(override) if override else Path.home() / ".shadetree-ai-plugins" / "code-guard"
    d = base / "sessions"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _file(session_id: str) -> Path:
    return state_dir() / (re.sub(r"[^A-Za-z0-9_.-]", "_", session_id or "default") + ".json")


def _read(path: Path) -> list[str]:
    try:
        return list(json.loads(path.read_text())["files"])
    except (OSError, ValueError, KeyError, TypeError):
        return []


def touch(session_id: str, file_path: str) -> None:
    path = _file(session_id)
    files = _read(path)
    if file_path not in files:
        files.append(file_path)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"files": files, "updated": time.time()}))
    tmp.replace(path)


def pop(session_id: str) -> list[str]:
    """Return and clear this session's touched files."""
    path = _file(session_id)
    files = _read(path)
    path.unlink(missing_ok=True)
    return files


def prune(now: float | None = None) -> None:
    cutoff = (now or time.time()) - _MAX_AGE_S
    for path in state_dir().glob("*.json"):
        try:
            if path.stat().st_mtime < cutoff:
                path.unlink()
        except OSError:
            pass
