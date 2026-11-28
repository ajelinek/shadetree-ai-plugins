"""The plugin's name in the shared home, and the one-time move from the pre-0.2.0 layout.

`server` and `setup_check` both need the name, so it is defined once here.
"""

from __future__ import annotations

from pathlib import Path

from shadetree_ai_plugins_common import data_dir, home_root, migrate_legacy

PLUGIN = "audiobook-creator"
LOGGER_NAME = "shadetree-ai-plugins-audiobook-creator"
MODELS_SUBDIR = "models"


def model_dir() -> Path:
    """`<plugin home>/cache/models`, resolved per call so env changes are honored."""
    return data_dir(PLUGIN, "cache") / MODELS_SUBDIR


def migrate_legacy_layout() -> list[str]:
    """Move pre-0.2.0 files into the plugin home, once and never overwriting.

    - `~/.cache/audiobook-creator/models/` -> `<home>/cache/models/`
    - `<root>/<logger name>/<logger name>.log` -> `<home>/logs/<logger name>.log`

    Called once at server startup, before `get_logger` opens the log.
    """
    old_log_dir = home_root() / LOGGER_NAME
    log_name = f"{LOGGER_NAME}.log"
    moved = migrate_legacy(
        [
            (Path.home() / ".cache" / PLUGIN / MODELS_SUBDIR, model_dir()),
            (old_log_dir / log_name, data_dir(PLUGIN, "logs") / log_name),
        ]
    )
    try:
        old_log_dir.rmdir()  # only succeeds when nothing else was left behind
    except OSError:
        pass
    return moved
