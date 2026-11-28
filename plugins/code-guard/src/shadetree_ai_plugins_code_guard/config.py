"""Layered configuration: defaults < user < project < project-local < environment."""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from typing import Any

from .glob import matches
from .home import config_path, write_text_atomic

DEFAULTS_PATH = Path(__file__).with_name("defaults.json")
LEVELS = ("off", "info", "warn", "strict")
# Sections whose keys are free-form (validated elsewhere), so unknown-key checks skip them.
_FREE_FORM = {"languages", "paths", "actions"}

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


def convert_legacy_toml(new: Path) -> str | None:
    """Convert the pre-0.2 `.toml` sibling of `new` to JSON once; return a note if acted on.

    Runs only when `new` is absent; the old file is renamed to `<old>.migrated`, never deleted.
    """
    old = new.with_suffix(".toml")
    if new.exists() or not old.is_file():
        return None
    import tomllib  # legacy conversion only

    try:
        with old.open("rb") as fh:
            data = tomllib.load(fh)
        write_text_atomic(new, json.dumps(data, indent=2, sort_keys=True, default=str) + "\n")
        old.rename(old.with_name(old.name + ".migrated"))
    except (ValueError, OSError) as exc:  # TOMLDecodeError and UnicodeDecodeError are ValueErrors
        return f"could not convert {old} to JSON: {exc}"
    return f"converted {old} -> {new} (old file kept as {old.name}.migrated)"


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
        note = convert_legacy_toml(path)
        if note:
            warnings.append(note)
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
    return cfg, warnings


def effective(cfg: dict[str, Any], rel_path: str) -> dict[str, Any]:
    """Apply the per-language override, then the first matching `[[paths]]` block."""
    out = copy.deepcopy(cfg)
    lang = (cfg.get("languages") or {}).get(language_of(rel_path))
    if isinstance(lang, dict):
        out = deep_merge(out, lang)
    for block in cfg.get("paths") or []:
        if isinstance(block, dict) and matches(rel_path, [block.get("glob", "")]):
            out = deep_merge(out, {k: v for k, v in block.items() if k != "glob"})
            break
    return out
