"""Severity -> action mapping. `level` is a preset; `[actions]` overrides it."""

from __future__ import annotations

from typing import Any

ACTIONS = ("none", "log", "context", "block")

PRESETS: dict[str, dict[str, str]] = {
    "off": {"warn": "none", "error": "none"},
    "info": {"warn": "log", "error": "context"},
    "warn": {"warn": "context", "error": "context"},
    "strict": {"warn": "context", "error": "block"},
}


def action_for(eff: dict[str, Any], severity: str) -> str:
    level = eff.get("level", "warn")
    if level == "off":
        return "none"
    explicit = (eff.get("actions") or {}).get(severity)
    if explicit in ACTIONS:
        return explicit
    return PRESETS.get(level, PRESETS["warn"])[severity]
