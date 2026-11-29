"""The check interface. A check measures and returns findings; the runner does the rest."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Literal, Protocol

if TYPE_CHECKING:
    from ..context import Context

IGNORE_MARKER = "code-guard: ignore"


@dataclass
class Finding:
    check: str
    path: str  # project-relative, posix
    line: int
    severity: Literal["warn", "error"]
    message: str
    symbol: str | None = None
    hint: str | None = None
    key: str | None = None  # stable identity within (check, path) across edits; see outcomes
    metrics: dict[str, int] = field(default_factory=dict)  # breached metric label -> value
    occurrence: int = 0  # 0-based index among same-named symbols in the file (lizard repeats them)

    @property
    def ident(self) -> str:
        ident = f"{self.check}:{self.path}:{self.key or self.symbol or self.line}"
        return f"{ident}#{self.occurrence}" if self.occurrence else ident


class Check(Protocol):
    name: str
    phase: Literal["edit", "turn"]

    def run(self, ctx: Context, files: list[Path]) -> list[Finding]: ...


def ignored(lines: list[str], line: int) -> bool:
    """True if the 1-based `line`, or one of the two lines above it, carries the marker."""
    return any(IGNORE_MARKER in text for text in lines[max(0, line - 3) : line])
