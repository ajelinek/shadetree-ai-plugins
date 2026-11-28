"""Shared helpers vendored into shadetree-ai-plugins plugins.

This package is never installed as its own distribution (see
pyproject.toml: `package = false`). Consuming plugins bundle a committed
copy in their own `src/` tree and list
`shadetree_ai_plugins_common` in their `[tool.uv.build-backend] module-name` list —
see scripts/vendor_common.py and docs/plugin-authoring.md for the procedure.
"""

from .fsutil import check_path
from .logging import get_logger
from .notify import notify
from .paths import config_path, data_dir, home_root, state_dir
from .secrets import delete_secret, get_secret, set_secret
from .storage import (
    ConfigError,
    connect_sqlite,
    home_status,
    load_config,
    load_project_config,
    migrate_legacy,
    read_json,
    save_config,
    update_config,
    write_json_atomic,
    write_text_atomic,
)

__all__ = [
    "ConfigError",
    "check_path",
    "config_path",
    "connect_sqlite",
    "data_dir",
    "delete_secret",
    "get_logger",
    "get_secret",
    "home_root",
    "home_status",
    "load_config",
    "load_project_config",
    "migrate_legacy",
    "notify",
    "read_json",
    "save_config",
    "set_secret",
    "state_dir",
    "update_config",
    "write_json_atomic",
    "write_text_atomic",
]
