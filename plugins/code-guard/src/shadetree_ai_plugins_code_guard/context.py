"""Per-run context shared by every check."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import effective, language_of
from .pathglob import matches


@dataclass
class Context:
    root: Path
    cfg: dict[str, Any]
    warnings: list[str] = field(default_factory=list)

    def rel(self, path: Path) -> str | None:
        """Posix path relative to the project root, or None if outside it."""
        try:
            return path.resolve().relative_to(self.root).as_posix()
        except ValueError:
            return None

    def eff(self, path: Path) -> dict[str, Any]:
        rel = self.rel(path)
        return effective(self.cfg, rel if rel is not None else path.name)

    def in_scope(self, path: Path) -> bool:
        rel = self.rel(path)
        if rel is None or not path.is_file():
            return False
        scope = self.cfg["scope"]
        if not matches(rel, scope["include"]) or matches(rel, scope["exclude"]):
            return False
        langs = scope.get("languages") or []
        if langs and language_of(rel) not in langs:
            return False
        try:
            return path.stat().st_size <= int(scope["max_file_kb"]) * 1024
        except OSError:
            return False
