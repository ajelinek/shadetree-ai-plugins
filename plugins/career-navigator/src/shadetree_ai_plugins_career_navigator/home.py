"""The plugin home (`~/.shadetree-ai-plugins/career-navigator/`) and the one-time
move of the pre-0.2.0 flat layout into it.

Layout: `state/student_profile.json` (see profile_store.py) and
`state/student_preferences.json` (see preferences_store.py). Both stores call
`migrate()` before resolving their paths; it is a few `stat` calls once the
legacy files are gone, so it is safe to run on every access.
"""

from __future__ import annotations

import logging
from pathlib import Path

from shadetree_ai_plugins_common import (
    config_path,
    data_dir,
    home_root,
    load_config,
    migrate_legacy,
    save_config,
    state_dir,
    write_json_atomic,
)

HOME = "career-navigator"
# Pre-release 0.2.0 builds kept preferences under this key of config.json.
LEGACY_PREFERENCES_KEY = "preferences"
LOGGER_NAME = "shadetree-ai-plugins-career-navigator"


def migrate() -> list[str]:
    """Move or convert legacy top-level files once; never overwrite. Returns what moved."""
    home = state_dir(HOME)
    state = data_dir(HOME, "state")
    prefs_path = state / "student_preferences.json"
    # Before 0.2.0 the log lived in its own `<root>/<logger name>/` dir. The new
    # log is already open by import time, so the old one keeps a distinct name.
    old_log_dir = home_root() / LOGGER_NAME
    report = migrate_legacy(
        [
            (home / "student_profile.json", state / "student_profile.json"),
            (home / "student_preferences.json", prefs_path),
            (
                old_log_dir / f"{LOGGER_NAME}.log",
                data_dir(HOME, "logs") / f"{LOGGER_NAME}.pre-0.2.0.log",
            ),
        ]
    )
    if old_log_dir.is_dir() and not any(old_log_dir.iterdir()):
        old_log_dir.rmdir()
    report.extend(_move_preferences_out_of_config(prefs_path))
    for line in report:
        logging.getLogger(LOGGER_NAME).info("migrated %s", line)
    return report


def _move_preferences_out_of_config(prefs_path: Path) -> list[str]:
    """Move a pre-release `config.json["preferences"]` back to its state file once.

    Only when the state file is absent (never overwrite); the key is removed
    after the state file is written. With both present, both are left as is.
    """
    if not config_path(HOME).exists() or prefs_path.exists():
        return []
    config = load_config(HOME, {})
    data = config.get(LEGACY_PREFERENCES_KEY)
    if not isinstance(data, dict):
        return []
    write_json_atomic(prefs_path, data)
    del config[LEGACY_PREFERENCES_KEY]
    save_config(HOME, config)
    return [f"config.json[{LEGACY_PREFERENCES_KEY!r}] -> {prefs_path}"]
