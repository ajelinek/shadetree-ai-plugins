"""Reads/writes `state/student_preferences.json` in the plugin home —
append-only freeform memory: reactions to specific presented careers, plus
general notes that don't fit `student_profile.json`'s fixed schema. Never
overwritten wholesale; only ever appended to.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from shadetree_ai_plugins_common import data_dir, read_json, write_json_atomic

from .home import HOME, migrate

REACTIONS = ("liked", "disliked", "neutral", "unspecified")


def default_preferences() -> dict[str, Any]:
    return {"career_explorations": [], "general_notes": []}


def preferences_path() -> Path:
    migrate()
    return data_dir(HOME, "state") / "student_preferences.json"


def load_preferences() -> dict[str, Any]:
    data = read_json(preferences_path(), {})
    prefs = default_preferences()
    if not isinstance(data, dict):
        return prefs
    if isinstance(data.get("career_explorations"), list):
        prefs["career_explorations"] = data["career_explorations"]
    if isinstance(data.get("general_notes"), list):
        prefs["general_notes"] = data["general_notes"]
    return prefs


def save_preferences(prefs: dict[str, Any]) -> dict[str, Any]:
    write_json_atomic(preferences_path(), prefs)
    return prefs


def append_general_note(note: str) -> dict[str, Any]:
    prefs = load_preferences()
    prefs["general_notes"].append(note)
    return save_preferences(prefs)


def append_career_exploration(entry: dict[str, Any]) -> dict[str, Any]:
    prefs = load_preferences()
    prefs["career_explorations"].append(entry)
    return save_preferences(prefs)


def disliked_top_code_pairs(
    prefs: dict[str, Any], occupations_by_soc: dict[str, Any]
) -> set[frozenset]:
    """Two-code 'category' signatures (e.g. {I, A}) of occupations the student
    has already disliked — used to deprioritize similar categories even when
    RIASEC alone would suggest a fit (PRD Stage 3 personalization)."""
    pairs: set[frozenset] = set()
    for entry in prefs["career_explorations"]:
        if entry.get("student_reaction") != "disliked":
            continue
        occ = occupations_by_soc.get(entry.get("onet_soc_code"))
        if occ and len(occ.get("top_codes", [])) >= 2:
            pairs.add(frozenset(occ["top_codes"][:2]))
    return pairs
