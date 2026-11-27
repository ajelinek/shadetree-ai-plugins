"""Per-solution plugin homes, shared across every shadetree-ai-plugins plugin.

Every plugin keeps all its data in one host-neutral home,
`~/.shadetree-ai-plugins/<name>/`, so Claude and Codex share it. The single
`SHADETREE_AI_PLUGINS_HOME` variable moves the root (tests point it at a temp dir).
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

HOME_ENV = "SHADETREE_AI_PLUGINS_HOME"
DataKind = Literal["state", "cache", "logs"]
_DATA_KINDS = frozenset({"state", "cache", "logs"})


def home_root() -> Path:
    """Return the root of all plugin homes (not created)."""
    override = os.environ.get(HOME_ENV)
    if override:
        return Path(override).expanduser()
    return Path.home() / ".shadetree-ai-plugins"


def state_dir(name: str) -> Path:
    """Return (creating if needed, mode 0700) the plugin home `<root>/<name>/`."""
    d = home_root() / name
    d.mkdir(parents=True, exist_ok=True)
    d.chmod(0o700)
    return d


def data_dir(name: str, kind: DataKind) -> Path:
    """Return (creating if needed) `<plugin home>/<kind>/` for state, cache, or logs."""
    if kind not in _DATA_KINDS:
        raise ValueError(f"unknown data kind {kind!r}; expected one of {sorted(_DATA_KINDS)}")
    d = state_dir(name) / kind
    d.mkdir(exist_ok=True)
    return d


def config_path(name: str) -> Path:
    """Return the path of the plugin's `config.json` (the home is created, the file is not)."""
    return state_dir(name) / "config.json"
