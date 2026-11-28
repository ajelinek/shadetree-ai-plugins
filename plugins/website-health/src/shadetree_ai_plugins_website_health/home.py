"""The plugin's name in the shared home, and the one-time legacy layout move."""

from __future__ import annotations

from shadetree_ai_plugins_common.paths import data_dir, state_dir
from shadetree_ai_plugins_common.storage import migrate_legacy

PLUGIN = "website-health"


def migrate_legacy_layout() -> list[str]:
    """Move pre-0.2 history from the top of the plugin home into ``state/``.

    Runs once at server startup; never overwrites an existing target.
    """
    home = state_dir(PLUGIN)
    state = data_dir(PLUGIN, "state")
    return migrate_legacy((home / name, state / name) for name in ("history.sqlite3", "raw"))
