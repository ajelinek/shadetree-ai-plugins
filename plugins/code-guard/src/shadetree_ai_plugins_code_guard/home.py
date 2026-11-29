"""The plugin home and how code-guard writes inside it.

The home is Claude's per-plugin data folder, `$CLAUDE_PLUGIN_DATA`: code-guard is code-only (hooks
and commands, no skill reading its files), so it needs no shared ShadeTree root. Claude hands it to
every hook; the skill passes it to `doctor` / `set`. Kept across updates; Claude removes it when the
plugin is uninstalled from its last scope.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any, Literal

PLUGIN = "code-guard"
DATA_ENV = "CLAUDE_PLUGIN_DATA"
LOG_MAX_BYTES = 256 * 1024
EVENTS_MAX_BYTES = 1024 * 1024
STALE_AFTER_S = 7 * 24 * 3600  # per-session records untouched this long belong to ended sessions
DataKind = Literal["state", "cache", "logs", "db"]
_DATA_KINDS = frozenset({"state", "cache", "logs", "db"})


class NoPluginData(RuntimeError):
    """`$CLAUDE_PLUGIN_DATA` is unset, so there is nowhere to keep data."""


def plugin_home() -> Path:
    """The plugin home, `$CLAUDE_PLUGIN_DATA`, not created; raises `NoPluginData` when unset."""
    value = os.environ.get(DATA_ENV)
    if not value:
        raise NoPluginData(f"{DATA_ENV} is not set, so code-guard has no data folder")
    return Path(value).expanduser()


def state_dir() -> Path:
    """Return (creating if needed, mode 0700) the plugin home itself, not its `state/` folder.

    The name predates the `state/` subfolder; `data_dir("state")` is that folder.
    """
    d = plugin_home()
    d.mkdir(parents=True, exist_ok=True)
    d.chmod(0o700)
    return d


def data_dir(kind: DataKind) -> Path:
    """Return (creating if needed) `<plugin home>/<kind>/` for state, cache, logs, or db."""
    if kind not in _DATA_KINDS:
        raise ValueError(f"unknown data kind {kind!r}; expected one of {sorted(_DATA_KINDS)}")
    d = state_dir() / kind
    d.mkdir(exist_ok=True)
    return d


def config_path() -> Path:
    """The user-level `config.json` (the home is created, the file is not)."""
    return state_dir() / "config.json"


def write_text_atomic(path: Path, text: str) -> None:
    """Write `text` via a unique same-dir temp file, fsync and `os.replace`; no temp is left."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def write_json_atomic(path: Path, data: Any) -> None:
    """Write `data` as sorted, 2-space JSON with `write_text_atomic`."""
    write_text_atomic(path, json.dumps(data, indent=2, sort_keys=True) + "\n")


def read_json(path: Path) -> Any:
    """The JSON in `path`, or None when it is missing, unreadable or not JSON."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def prune_stale(entries: Iterable[Path], now: float | None = None) -> None:
    """Delete each file or folder in `entries` untouched for `STALE_AFTER_S`; skips any it can't."""
    cutoff = (time.time() if now is None else now) - STALE_AFTER_S
    for entry in entries:
        try:
            if entry.stat().st_mtime >= cutoff:
                continue
            if entry.is_dir():
                shutil.rmtree(entry)
            else:
                entry.unlink()
        except OSError:
            pass


def append_capped(path: Path, line: str, max_bytes: int) -> None:
    """Append one line in a single write; past `max_bytes` drop the oldest half.

    The trim is an unlocked read-modify-write: a line another session appends between the read
    and the replace is lost. Acceptable for a capped log or history; not for records that must
    survive (those are one file each).
    """
    with path.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")
    if path.stat().st_size > max_bytes:
        text = path.read_text(encoding="utf-8", errors="replace")
        kept = text[len(text) // 2 :]
        write_text_atomic(path, kept[kept.find("\n") + 1 :])


def log_line(message: str) -> None:
    """Append a line to `logs/code-guard.log`; past 256 KB drop the oldest half. Never raises."""
    try:
        line = " ".join(message.split())
        path = data_dir("logs") / f"{PLUGIN}.log"
        append_capped(path, f"{time.strftime('%Y-%m-%dT%H:%M:%S')} {line}", LOG_MAX_BYTES)
    except (OSError, NoPluginData):
        pass
