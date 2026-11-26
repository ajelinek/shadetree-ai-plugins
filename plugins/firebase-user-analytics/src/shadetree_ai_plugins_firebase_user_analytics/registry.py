"""Project registry: alias -> Firebase project ID, in the plugin state dir (non-secret).

``~/.shadetree-ai-plugins/firebase-user-analytics/config.json``::

    {"projects": {"acme": {"projectId": "acme-prod"}}, "default": "acme"}
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from shadetree_ai_plugins_common.paths import state_dir

PLUGIN = "firebase-user-analytics"
ALIAS = re.compile(r"[a-z0-9][a-z0-9_-]{0,39}")
PROJECT_ID = re.compile(r"[a-z][a-z0-9.:-]{3,63}")


class ConfigError(ValueError):
    pass


def root() -> Path:
    d = state_dir(PLUGIN)
    d.chmod(0o700)
    return d


def config_path() -> Path:
    return root() / "config.json"


def load() -> dict[str, Any]:
    path = config_path()
    if not path.exists():
        return {"projects": {}, "default": None}
    try:
        data = json.loads(path.read_text())
    except ValueError:
        raise ConfigError(f"{path} is not valid JSON.") from None
    data.setdefault("projects", {})
    data.setdefault("default", None)
    return data


def _save(data: dict[str, Any]) -> None:
    config_path().write_text(json.dumps(data, indent=2, sort_keys=True))


def upsert(alias: str, project_id: str, make_default: bool = False) -> dict[str, Any]:
    if not ALIAS.fullmatch(alias):
        raise ConfigError("alias must be lowercase letters, digits, '-' or '_' (max 40).")
    if not PROJECT_ID.fullmatch(project_id):
        raise ConfigError(f"{project_id!r} does not look like a Firebase/GCP project ID.")
    data = load()
    data["projects"][alias] = {"projectId": project_id}
    if make_default or not data["default"]:
        data["default"] = alias
    _save(data)
    return data


def remove(alias: str) -> dict[str, Any]:
    data = load()
    if alias not in data["projects"]:
        raise ConfigError(f"No project registered as {alias!r}.")
    del data["projects"][alias]
    if data["default"] == alias:
        data["default"] = next(iter(sorted(data["projects"])), None)
    _save(data)
    return data


def resolve(project: str | None) -> tuple[str, str]:
    """Return (alias, projectId) for an alias, a registered project ID, or the default."""
    data = load()
    projects = data["projects"]
    if project is None:
        if data["default"] in projects:
            project = data["default"]
        elif len(projects) == 1:
            project = next(iter(projects))
        else:
            raise ConfigError("No project given and no default. Pass `project` (an alias) or "
                              "register one with configure_project.")
    if project in projects:
        return project, projects[project]["projectId"]
    for alias, entry in projects.items():
        if entry["projectId"] == project:
            return alias, project
    raise ConfigError(f"{project!r} is not registered. Use configure_project(alias, "
                      "project_id) first (discover_projects lists candidates).")
