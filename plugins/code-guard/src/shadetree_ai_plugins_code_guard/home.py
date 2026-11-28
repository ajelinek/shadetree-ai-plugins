"""The plugin home and how code-guard writes inside it.

Same names and semantics as the shared common package's `paths` / `storage` helpers, kept inline
so the hook needs no vendored package.
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any, Literal

PLUGIN = "code-guard"
HOME_ENV = "SHADETREE_AI_PLUGINS_HOME"
LOG_MAX_BYTES = 256 * 1024
DataKind = Literal["state", "cache", "logs"]
_DATA_KINDS = frozenset({"state", "cache", "logs"})


def home_root() -> Path:
    """Root of all plugin homes, not created: `$SHADETREE_AI_PLUGINS_HOME` or the default."""
    override = os.environ.get(HOME_ENV)
    if override:
        return Path(override).expanduser()
    return Path.home() / ".shadetree-ai-plugins"


def state_dir() -> Path:
    """Return (creating if needed, mode 0700) the plugin home `<root>/code-guard/`."""
    d = home_root() / PLUGIN
    d.mkdir(parents=True, exist_ok=True)
    d.chmod(0o700)
    return d


def data_dir(kind: DataKind) -> Path:
    """Return (creating if needed) `<plugin home>/<kind>/` for state, cache, or logs."""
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


def migrate_legacy_layout() -> None:
    """Move the pre-0.2 `<home>/sessions/` to `<home>/state/sessions/` once. Never raises."""
    home = home_root() / PLUGIN
    old, new = home / "sessions", home / "state" / "sessions"
    if not old.is_dir() or new.exists():
        return
    try:
        new.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(old, new)
    except OSError:
        pass  # fail open: a fresh sessions dir is created on first use


def log_line(message: str) -> None:
    """Append a line to `logs/code-guard.log`; past 256 KB drop the oldest half. Never raises."""
    try:
        path = data_dir("logs") / f"{PLUGIN}.log"
        line = " ".join(message.split())
        with path.open("a", encoding="utf-8") as fh:
            fh.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S')} {line}\n")
        if path.stat().st_size > LOG_MAX_BYTES:
            text = path.read_text(encoding="utf-8", errors="replace")
            kept = text[len(text) // 2 :]
            write_text_atomic(path, kept[kept.find("\n") + 1 :])
    except OSError:
        pass
