"""User commands (`doctor`, `set`): run from the project directory, print plain text."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, TextIO

from .config import (
    LEVELS,
    convert_legacy_toml,
    find_root,
    layer_paths,
    load_config,
    read_layer,
    unknown_keys,
)
from .home import PLUGIN, home_root, write_json_atomic

SET_USAGE = "usage: python -m shadetree_ai_plugins_code_guard set user|project|local <key> <json>"


def doctor(args: list[str], cwd: Path, out: TextIO) -> int:
    """Print the home, each layer's status and the effective level; 1 if a layer is invalid."""
    root = find_root(cwd)
    cfg, warnings = load_config(root)  # also performs any pending legacy conversion
    print(f"home: {home_root() / PLUGIN}", file=out)
    print(f"project root: {root}", file=out)
    invalid = False
    for name, path in layer_paths(root).items():
        layer, problem = read_layer(path)
        status = "invalid" if problem else "ok" if layer is not None else "missing"
        invalid = invalid or bool(problem)
        detail = f" ({problem})" if problem else ""
        print(f"{name:8} {status:8} {path}{detail}", file=out)
    forced = os.environ.get("CODE_GUARD_LEVEL", "")
    env = f"{forced} (overrides every file)" if forced else "not set"
    print(f"CODE_GUARD_LEVEL: {env}", file=out)
    print(f"level: {cfg['level']}", file=out)
    for warning in warnings:
        print(f"warning: {warning}", file=out)
    return 1 if invalid else 0


def _refuse(out: TextIO, why: str) -> int:
    print(f"code-guard: {why}; nothing written", file=out)
    return 1


def set_value(args: list[str], cwd: Path, out: TextIO) -> int:
    """Set one dotted key in one layer, keeping every other key; refuses rather than guess."""
    if len(args) != 3:
        return _refuse(out, SET_USAGE)
    layer_name, key, raw = args
    paths = layer_paths(find_root(cwd))
    if layer_name not in paths:
        return _refuse(out, f"layer must be one of {', '.join(paths)}, not '{layer_name}'")
    keys = key.split(".")
    if not all(keys):
        return _refuse(out, f"'{key}' is not a dotted key")
    try:
        value = json.loads(raw)
    except ValueError as exc:
        return _refuse(out, f"{raw!r} is not a JSON value ({exc}); quote strings as '\"text\"'")
    nested: Any = value
    for part in reversed(keys):
        nested = {part: nested}
    bad = unknown_keys(nested)
    if bad:
        return _refuse(out, f"unknown key '{bad[0]}'")
    if key == "level" and value not in LEVELS:
        return _refuse(out, f"level must be one of {', '.join(LEVELS)}")
    path = paths[layer_name]
    note = convert_legacy_toml(path)
    if note:
        print(f"code-guard: {note}", file=out)
    layer, problem = read_layer(path)
    if problem:
        return _refuse(out, f"{path} is invalid ({problem}); fix it by hand first")
    layer = layer or {}
    node = layer
    for part in keys[:-1]:
        node = node.setdefault(part, {})
        if not isinstance(node, dict):
            return _refuse(out, f"'{part}' in {path} is not an object")
    old = json.dumps(node[keys[-1]]) if keys[-1] in node else "(unset)"
    node[keys[-1]] = value
    write_json_atomic(path, layer)
    print(f"code-guard: {key} in {path}: {old} -> {json.dumps(value)}", file=out)
    return 0


COMMANDS = {"doctor": doctor, "set": set_value}
