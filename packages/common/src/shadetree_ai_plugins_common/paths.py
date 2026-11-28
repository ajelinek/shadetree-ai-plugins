"""Per-solution plugin homes, shared across every shadetree-ai-plugins plugin.

Every plugin keeps all its data in Claude's per-plugin data directory, the one
Claude exports as `CLAUDE_PLUGIN_DATA`:
`~/.claude/plugins/data/<name>-shadetree-ai-plugins/`. When the variable is not
set (a Bash-tool script, a test, a host that doesn't export it), the same path
is built from `CLAUDE_CONFIG_DIR` (default `~/.claude`). `SHADETREE_AI_PLUGINS_HOME`
still wins over both and puts the home at `<root>/<name>/` (tests point it at a
temp dir).
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

HOME_ENV = "SHADETREE_AI_PLUGINS_HOME"
PLUGIN_DATA_ENV = "CLAUDE_PLUGIN_DATA"
CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR"
MARKETPLACE = "shadetree-ai-plugins"
DataKind = Literal["state", "cache", "logs"]
_DATA_KINDS = frozenset({"state", "cache", "logs"})


def claude_data_root() -> Path:
    """Return Claude's plugin data root, `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins/data` (not created)."""
    config_dir = os.environ.get(CONFIG_DIR_ENV)
    base = Path(config_dir).expanduser() if config_dir else Path.home() / ".claude"
    return base / "plugins" / "data"


def plugin_home(name: str) -> Path:
    """Return the plugin home without creating it.

    `$SHADETREE_AI_PLUGINS_HOME/<name>` if that is set, else `$CLAUDE_PLUGIN_DATA`,
    else `<claude data root>/<name>-shadetree-ai-plugins`.
    """
    override = os.environ.get(HOME_ENV)
    if override:
        return Path(override).expanduser() / name
    plugin_data = os.environ.get(PLUGIN_DATA_ENV)
    if plugin_data:
        return Path(plugin_data).expanduser()
    return claude_data_root() / f"{name}-{MARKETPLACE}"


def state_dir(name: str) -> Path:
    """Return (creating if needed, mode 0700) the plugin home."""
    d = plugin_home(name)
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
