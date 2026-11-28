"""Shared storage helpers: atomic JSON, plugin config, SQLite, and legacy migration.

Claude and Codex can run the same plugin at once against the same home, so
JSON is written atomically and SQLite opens in WAL mode with a busy timeout.
"""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from .paths import config_path


def read_json(path: Path, default: Any) -> Any:
    """Return the JSON at `path`, or `default` if missing or invalid (the file is left alone)."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json_atomic(path: Path, data: Any) -> None:
    """Write `data` as pretty, sorted JSON via a same-dir temp file and `os.replace`."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, indent=2, sort_keys=True) + "\n"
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


def _read_dict(path: Path) -> dict[str, Any]:
    data = read_json(path, {})
    return data if isinstance(data, dict) else {}


def load_config(name: str, defaults: dict[str, Any]) -> dict[str, Any]:
    """Return `{**defaults, **config.json}`; a missing or non-object file gives the defaults.

    Never writes.
    """
    return {**defaults, **_read_dict(config_path(name))}


def save_config(name: str, data: dict[str, Any]) -> None:
    """Replace the plugin's `config.json` atomically."""
    write_json_atomic(config_path(name), data)


def update_config(name: str, **changes: Any) -> dict[str, Any]:
    """Merge `changes` into `config.json`, save, and return the result (last writer wins)."""
    merged = {**_read_dict(config_path(name)), **changes}
    save_config(name, merged)
    return merged


def load_project_config(name: str, project_root: Path) -> dict[str, Any]:
    """Return `.claude/<name>.json` overlaid by `.claude/<name>.local.json` in `project_root`."""
    claude = Path(project_root) / ".claude"
    return {**_read_dict(claude / f"{name}.json"), **_read_dict(claude / f"{name}.local.json")}


def connect_sqlite(path: Path, *, timeout: float = 5.0, **kwargs: Any) -> sqlite3.Connection:
    """Open a read-write SQLite database in WAL mode with a busy timeout, creating its parent."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=timeout, **kwargs)
    try:
        conn.execute(f"PRAGMA busy_timeout = {int(timeout * 1000)}")
        conn.execute("PRAGMA journal_mode = WAL")
    except BaseException:
        conn.close()
        raise
    return conn


def migrate_legacy(moves: Iterable[tuple[Path, Path]]) -> list[str]:
    """Move each legacy `old` to `new` once; never overwrite or merge. Returns what happened.

    A pair is skipped when `old` is missing or `new` already exists, so a second
    run is a no-op. A failed move is reported as `failed: <old>: <reason>` and does
    not stop the rest.
    """
    report: list[str] = []
    for old, new in moves:
        old, new = Path(old), Path(new)
        if not old.exists() or new.exists():
            continue
        try:
            new.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(old), str(new))
        except OSError as exc:
            report.append(f"failed: {old}: {exc}")
            continue
        report.append(f"{old} -> {new}")
    return report
