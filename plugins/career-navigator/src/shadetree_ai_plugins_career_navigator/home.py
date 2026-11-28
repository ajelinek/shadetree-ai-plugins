"""The plugin home (`~/.shadetree-ai-plugins/career-navigator/`) and the one-time
move of the pre-0.2.0 flat layout into it.

Layout: `state/student_profile.json` (see profile_store.py),
`state/student_preferences.json` (see preferences_store.py) and
`logs/shadetree-ai-plugins-career-navigator.log`. `config.json` is not used.
server.py calls `migrate_legacy_layout()` once at startup, before `get_logger`
opens the log, so the old log moves under the same name.
"""

from __future__ import annotations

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

PLUGIN = "career-navigator"
LOGGER_NAME = "shadetree-ai-plugins-career-navigator"
# Pre-release 0.2.0 builds kept preferences under this key of config.json.
LEGACY_PREFERENCES_KEY = "preferences"


def migrate_legacy_layout() -> list[str]:
    """Move or convert legacy files once; never overwrite. Returns what moved."""
    home = state_dir(PLUGIN)
    state = data_dir(PLUGIN, "state")
    prefs_path = state / "student_preferences.json"
    # Before 0.2.0 the log lived in its own `<root>/<logger name>/` dir.
    old_log_dir = home_root() / LOGGER_NAME
    report = migrate_legacy(
        [
            (home / "student_profile.json", state / "student_profile.json"),
            (home / "student_preferences.json", prefs_path),
            (
                old_log_dir / f"{LOGGER_NAME}.log",
                data_dir(PLUGIN, "logs") / f"{LOGGER_NAME}.log",
            ),
        ]
    )
    if old_log_dir.is_dir() and not any(old_log_dir.iterdir()):
        old_log_dir.rmdir()
    report.extend(_move_preferences_out_of_config(prefs_path))
    return report


def _move_preferences_out_of_config(prefs_path: Path) -> list[str]:
    """Move a pre-release `config.json["preferences"]` back to its state file once.

    Only when the state file is absent (never overwrite); the key is removed
    after the state file is written, and `config.json` is deleted when nothing
    else is left in it. With both present, both are left as is. An invalid
    `config.json` reads as empty and is never touched.
    """
    path = config_path(PLUGIN)
    if not path.exists() or prefs_path.exists():
        return []
    config = load_config(PLUGIN, {})
    data = config.get(LEGACY_PREFERENCES_KEY)
    if not isinstance(data, dict):
        return []
    write_json_atomic(prefs_path, data)
    del config[LEGACY_PREFERENCES_KEY]
    if config:
        save_config(PLUGIN, config)
    else:
        path.unlink()
    return [f"config.json[{LEGACY_PREFERENCES_KEY!r}] -> {prefs_path}"]
