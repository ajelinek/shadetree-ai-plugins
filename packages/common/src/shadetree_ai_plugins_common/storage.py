"""Shared storage helpers: atomic JSON and text, plugin config, SQLite, and legacy migration.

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

from .paths import config_path, home_root


def read_json(path: Path, default: Any) -> Any:
    """Return the JSON at `path`, or `default` if missing or invalid (the file is left alone)."""
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


class ConfigError(ValueError):
    """`config.json` exists but is not a valid JSON object; it is left untouched."""


def write_text_atomic(path: Path, text: str) -> None:
    """Write `text` (jsonl, md, html, ...) via a same-dir temp file and `os.replace`."""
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
    """Write `data` as pretty, sorted JSON via a same-dir temp file and `os.replace`."""
    write_text_atomic(path, json.dumps(data, indent=2, sort_keys=True) + "\n")


def _read_dict(path: Path) -> dict[str, Any]:
    data = read_json(path, {})
    return data if isinstance(data, dict) else {}


def _read_existing_config(path: Path) -> dict[str, Any]:
    """Return the config object at `path` ({} when missing); raise ConfigError if invalid."""
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise ConfigError(f"{path} is not valid JSON ({exc}); fix or remove it") from exc
    if not isinstance(data, dict):
        raise ConfigError(f"{path} must contain a JSON object; fix or remove it")
    return data


def load_config(name: str, defaults: dict[str, Any]) -> dict[str, Any]:
    """Return `{**defaults, **config.json}`; a missing or non-object file gives the defaults.

    Never writes.
    """
    return {**defaults, **_read_dict(config_path(name))}


def save_config(name: str, data: dict[str, Any]) -> None:
    """Replace the plugin's `config.json` atomically."""
    write_json_atomic(config_path(name), data)


def update_config(name: str, **changes: Any) -> dict[str, Any]:
    """Merge `changes` into `config.json`, save, and return the result (last writer wins).

    Raises ConfigError, without writing, when the existing file is not a valid JSON object.
    """
    merged = {**_read_existing_config(config_path(name)), **changes}
    save_config(name, merged)
    return merged


def home_status(name: str) -> dict[str, Any]:
    """Describe the plugin home and its `config.json` for a `check_setup` result.

    `valid` is False only when the file exists but is not a JSON object; a missing
    file is valid (defaults apply). Never writes or creates anything.
    """
    path = home_root() / name / "config.json"  # read-only: never creates the home
    exists = path.exists()
    valid = True
    if exists:
        try:
            _read_existing_config(path)
        except (ConfigError, OSError):
            valid = False
    return {
        "home": str(path.parent),
        "config": {"path": str(path), "exists": exists, "valid": valid},
    }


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
