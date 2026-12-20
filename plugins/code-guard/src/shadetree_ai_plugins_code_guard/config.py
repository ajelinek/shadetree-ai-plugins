"""Layered configuration: defaults < user < project < project-local < environment."""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from typing import Any

from .home import config_path
from .pathglob import matches

DEFAULTS_PATH = Path(__file__).with_name("defaults.json")
LEVELS = ("off", "info", "warn", "strict")
TURN_SUMMARY = ("toast", "chat", "off")
# Dotted keys that take one of a fixed set of values.
CHOICES = {"level": LEVELS, "report.turn_summary": TURN_SUMMARY}
# Sections whose keys are free-form (validated elsewhere), so unknown-key checks skip them.
_FREE_FORM = {"languages", "paths", "actions"}
_UNSET = object()  # a dotted key the layer does not set

LANGUAGES = {
    ".py": "python",
    ".pyi": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".vue": "vue",
    ".go": "go",
    ".java": "java",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".swift": "swift",
    ".rb": "ruby",
    ".php": "php",
    ".cs": "csharp",
    ".rs": "rust",
    ".scala": "scala",
    ".c": "cpp",
    ".h": "cpp",
    ".cc": "cpp",
    ".cpp": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".m": "objectivec",
    ".mm": "objectivec",
    ".lua": "lua",
    ".dart": "dart",
    ".zig": "zig",
    ".pl": "perl",
    ".r": "r",
    ".sol": "solidity",
}


def language_of(path: str | Path) -> str:
    suffix = Path(path).suffix.lower()
    return LANGUAGES.get(suffix, suffix.lstrip("."))


def deep_merge(base: dict[str, Any], over: dict[str, Any]) -> dict[str, Any]:
    """Maps merge recursively; lists and scalars replace."""
    out = copy.deepcopy(base)
    for key, value in over.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = deep_merge(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def _unknown(layer: dict[str, Any], schema: dict[str, Any], prefix: str = "") -> list[str]:
    bad: list[str] = []
    for key, value in layer.items():
        dotted = f"{prefix}{key}"
        if not prefix and key in _FREE_FORM:
            continue
        if key not in schema:
            bad.append(dotted)
        elif isinstance(value, dict) and isinstance(schema[key], dict):
            bad += _unknown(value, schema[key], dotted + ".")
    return bad


def load_defaults() -> dict[str, Any]:
    return json.loads(DEFAULTS_PATH.read_text())


def unknown_keys(layer: dict[str, Any]) -> list[str]:
    """Dotted keys in `layer` that the defaults don't define (free-form sections excepted)."""
    return _unknown(layer, load_defaults())


def _shape_problem(layer: dict[str, Any], schema: dict[str, Any], prefix: str = "") -> str | None:
    for key, value in layer.items():
        if (not prefix and key in _FREE_FORM) or key not in schema:
            continue
        dotted = f"{prefix}{key}"
        if isinstance(schema[key], dict):
            if not isinstance(value, dict):
                return f"{dotted} must be a JSON object"
            problem = _shape_problem(value, schema[key], dotted + ".")
            if problem:
                return problem
    return None


def invalid_value(layer: dict[str, Any]) -> str | None:
    """Why `layer` can't be used: a section that isn't an object, or a value outside `CHOICES`."""
    problem = _shape_problem(layer, load_defaults())
    if problem:
        return problem
    for dotted, allowed in CHOICES.items():
        node: Any = layer
        for part in dotted.split("."):
            node = node.get(part, _UNSET) if isinstance(node, dict) else _UNSET
        if node is not _UNSET and node not in allowed:
            return f"{dotted} must be one of {', '.join(allowed)}"
    return None


def layer_paths(root: Path) -> dict[str, Path]:
    """The config files, lowest precedence first, by layer name."""
    return {
        "user": config_path(),
        "project": root / ".claude" / "code-guard.json",
        "local": root / ".claude" / "code-guard.local.json",
    }


def read_layer(path: Path) -> tuple[dict[str, Any] | None, str | None]:
    """`(layer, None)` if valid, `(None, problem)` if unusable, `(None, None)` if missing."""
    if not path.is_file():
        return None, None
    try:
        layer = json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, OSError) as exc:
        return None, str(exc)
    if not isinstance(layer, dict):
        return None, "not a JSON object"
    return layer, None


def find_root(cwd: str | Path) -> Path:
    """Nearest ancestor containing `.git`, else `cwd` itself."""
    start = Path(cwd).resolve()
    for candidate in (start, *start.parents):
        if (candidate / ".git").exists():
            return candidate
    return start


def load_config(root: Path, env: dict[str, str] | None = None) -> tuple[dict[str, Any], list[str]]:
    """Return (merged config, warnings). Never raises on bad user files."""
    env = os.environ if env is None else env
    defaults = load_defaults()
    cfg, warnings = copy.deepcopy(defaults), []
    for path in layer_paths(root).values():
        layer, problem = read_layer(path)
        if problem:
            warnings.append(f"ignored {path}: {problem}")
        if layer is None:
            continue
        for key in _unknown(layer, defaults):
            warnings.append(f"{path.name}: unknown key '{key}' (ignored)")
        cfg = deep_merge(cfg, layer)
    forced = env.get("CODE_GUARD_LEVEL", "").strip().lower()
    if forced:
        if forced in LEVELS:
            cfg["level"] = forced
        else:
            warnings.append(f"CODE_GUARD_LEVEL='{forced}' is not one of {', '.join(LEVELS)}")
    if cfg.get("level") not in LEVELS:
        warnings.append(f"level '{cfg.get('level')}' is invalid; using 'warn'")
        cfg["level"] = "warn"
    report = cfg.get("report")
    if not isinstance(report, dict):
        warnings.append("report must be a JSON object; using the defaults")
        report = defaults["report"]
    if report.get("turn_summary") not in TURN_SUMMARY:
        choices = ", ".join(TURN_SUMMARY)
        warnings.append(f"report.turn_summary must be one of {choices}; using 'toast'")
        report["turn_summary"] = "toast"
    cfg["report"] = report
    return cfg, warnings


def override_key(cfg: dict[str, Any], rel_path: str) -> tuple[str, int | None]:
    """All `effective` reads of a path: its language and the index of its first matching
    `paths` rule (None if none), so files with the same key share one effective config."""
    for index, block in enumerate(cfg.get("paths") or []):
        if isinstance(block, dict) and matches(rel_path, [block.get("glob", "")]):
            return language_of(rel_path), index
    return language_of(rel_path), None


def effective(cfg: dict[str, Any], rel_path: str) -> dict[str, Any]:
    """Apply the per-language override, then the first matching `paths` rule."""
    lang_name, index = override_key(cfg, rel_path)
    out = copy.deepcopy(cfg)
    lang = (cfg.get("languages") or {}).get(lang_name)
    if isinstance(lang, dict):
        out = deep_merge(out, lang)
    if index is not None:
        out = deep_merge(out, {k: v for k, v in cfg["paths"][index].items() if k != "glob"})
    return out
