"""Per-solution plugin homes, shared across every shadetree-ai-plugins plugin.

Every plugin keeps all its data under one root, `~/.shadetree-ai-plugins/`, in its own
folder: `~/.shadetree-ai-plugins/<name>/`. One root means a host that needs folder access
(Desktop, Cowork) is granted it once for every plugin. `SHADETREE_AI_PLUGINS_HOME`, if set,
replaces the root (tests point it at a temp dir).

The root is not Claude's per-plugin data dir, so Claude does not delete it on uninstall.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

HOME_ENV = "SHADETREE_AI_PLUGINS_HOME"
DEFAULT_ROOT = "~/.shadetree-ai-plugins"
DataKind = Literal["state", "cache", "logs", "db"]
_DATA_KINDS = frozenset({"state", "cache", "logs", "db"})


def plugins_root() -> Path:
    """Return the root holding every plugin home, without creating it.

    `$SHADETREE_AI_PLUGINS_HOME` if set, else `~/.shadetree-ai-plugins`.
    """
    return Path(os.environ.get(HOME_ENV) or DEFAULT_ROOT).expanduser()


def plugin_home(name: str) -> Path:
    """Return the plugin home, `<root>/<name>/`, without creating it."""
    return plugins_root() / name


def state_dir(name: str) -> Path:
    """Return (creating if needed, mode 0700) the plugin home.

    A root this call creates is made 0700 too; an existing root (an override pointing at a
    folder the user already has) keeps its mode.
    """
    root = plugins_root()
    if not root.exists():
        root.mkdir(parents=True, exist_ok=True)
        root.chmod(0o700)
    d = root / name
    d.mkdir(exist_ok=True)
    d.chmod(0o700)
    return d


def data_dir(name: str, kind: DataKind) -> Path:
    """Return (creating if needed) `<plugin home>/<kind>/` for state, cache, logs, or db."""
    if kind not in _DATA_KINDS:
        raise ValueError(f"unknown data kind {kind!r}; expected one of {sorted(_DATA_KINDS)}")
    d = state_dir(name) / kind
    d.mkdir(exist_ok=True)
    return d


def config_path(name: str) -> Path:
    """Return the path of the plugin's `config.json` (the home is created, the file is not)."""
    return state_dir(name) / "config.json"
