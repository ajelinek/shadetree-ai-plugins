"""Per-function complexity, length, parameter and nesting limits, measured by lizard.

Lizard is wrapped in `LizardAnalyzer` so the engine can be swapped without touching config,
levels or reporting.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

import lizard

from .. import gitutil
from .base import Finding, ignored

if TYPE_CHECKING:
    from ..context import Context

# (config key, label, FunctionMetrics attribute)
METRICS = [
    ("ccn", "CCN", "ccn"),
    ("nloc", "NLOC", "nloc"),
    ("params", "params", "params"),
    ("nesting", "nesting", "nesting"),
    ("cognitive", "cognitive", "cognitive"),
]
FILE_KEY = "<file>"
FILE_LABEL = "file NLOC"


@dataclass
class FunctionMetrics:
    name: str
    start: int
    ccn: int
    nloc: int
    params: int
    nesting: int
    cognitive: int


@dataclass
class FileMetrics:
    nloc: int
    functions: list[FunctionMetrics]


class LizardAnalyzer:
    def __init__(self, nesting: bool = False, cognitive: bool = False) -> None:
        names = (["ns"] if nesting else []) + (["cognitive"] if cognitive else [])
        self._analyzer = lizard.FileAnalyzer(lizard.get_extensions(names))

    def analyze(self, filename: str, code: str) -> FileMetrics | None:
        if lizard.get_reader_for(filename) is None:
            return None
        info = self._analyzer.analyze_source_code(filename, code)
        return FileMetrics(
            nloc=info.nloc,
            functions=[
                FunctionMetrics(
                    name=f.name,
                    start=f.start_line,
                    ccn=f.cyclomatic_complexity,
                    nloc=f.nloc,
                    params=f.parameter_count,
                    nesting=getattr(f, "max_nested_structures", 0),
                    cognitive=getattr(f, "cognitive_complexity", 0),
                )
                for f in info.function_list
            ],
        )


def _severity(value: int, limits: dict[str, Any]) -> str | None:
    if value >= limits["error"]:
        return "error"
    if value >= limits["warn"]:
        return "warn"
    return None


def _breaches(func: FunctionMetrics, cc: dict[str, Any]) -> list[tuple[str, str, str, int, int]]:
    """(severity, label, attribute, value, limit) for each enabled metric at or over a threshold."""
    out = []
    for key, label, attr in METRICS:
        limits = cc[key]
        value = getattr(func, attr)
        sev = _severity(value, limits) if limits.get("enabled", True) else None
        if sev:
            out.append((sev, label, attr, value, limits[sev]))
    return out


def _by_name(functions: list[FunctionMetrics]) -> dict[str, list[FunctionMetrics]]:
    grouped: dict[str, list[FunctionMetrics]] = {}
    for f in functions:
        grouped.setdefault(f.name, []).append(f)
    return grouped


def _analyze(path: Path, analyzer: LizardAnalyzer) -> tuple[str, FileMetrics] | None:
    """`(code, metrics)` for `path`; None when it is unreadable or lizard has no reader for it."""
    try:
        code = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return None
    now = analyzer.analyze(path.name, code)
    return None if now is None else (code, now)


class ComplexityCheck:
    name = "complexity"
    phase = "edit"

    def run(self, ctx: Context, files: list[Path]) -> list[Finding]:
        findings: list[Finding] = []
        for path in files:
            eff = ctx.eff(path)
            cc = eff["checks"]["complexity"]
            if not cc.get("enabled", True) or eff.get("level") == "off":
                continue
            rel = ctx.rel(path)
            analyzer = LizardAnalyzer(cc["nesting"]["enabled"], cc["cognitive"]["enabled"])
            analyzed = _analyze(path, analyzer)
            if analyzed is None:
                continue
            code, now = analyzed
            before = None
            if eff["report"]["only_changed"]:
                old = gitutil.show_head(ctx.root, rel)
                before = analyzer.analyze(path.name, old) if old is not None else None
            findings += self._file_findings(rel, code.splitlines(), now, before, cc)
        return findings

    def _file_findings(
        self,
        rel: str,
        lines: list[str],
        now: FileMetrics,
        before: FileMetrics | None,
        cc: dict[str, Any],
    ) -> list[Finding]:
        out: list[Finding] = []
        old_by_name = _by_name(before.functions) if before else {}
        seen: dict[str, int] = {}
        for func in now.functions:
            index = seen.get(func.name, 0)
            seen[func.name] = index + 1
            old = old_by_name.get(func.name, [])
            prior = old[index] if index < len(old) else None
            breaches = _breaches(func, cc)
            if prior is not None:  # delta: only metrics that got worse (b[2] attr, b[3] value)
                breaches = [b for b in breaches if b[3] > getattr(prior, b[2])]
            if not breaches or ignored(lines, func.start):
                continue
            severity = "error" if any(b[0] == "error" for b in breaches) else "warn"
            detail = ", ".join(
                f"{label} {value} (limit {limit})" for _, label, _, value, limit in breaches
            )
            out.append(
                Finding(
                    check=self.name,
                    path=rel,
                    line=func.start,
                    severity=severity,
                    symbol=func.name,
                    message=detail,
                    hint="Consider splitting by responsibility or using early returns.",
                    metrics={label: value for _, label, _, value, _ in breaches},
                    occurrence=index,
                )
            )
        limits = cc["file_nloc"]
        if limits.get("enabled", True):
            sev = _severity(now.nloc, limits)
            worse = before is None or now.nloc > before.nloc
            if sev and worse and not ignored(lines, 1):
                out.append(
                    Finding(
                        check=self.name,
                        path=rel,
                        line=1,
                        severity=sev,
                        message=f"file is {now.nloc} NLOC (limit {limits[sev]})",
                        hint="Consider splitting the file by responsibility.",
                        key=FILE_KEY,
                        metrics={FILE_LABEL: now.nloc},
                    )
                )
        return out


def measure(
    path: Path, symbol: str | None, occurrence: int = 0
) -> tuple[int, dict[str, int]] | None:
    """`(start line, every metric by label)` for the `occurrence`-th function named `symbol` in
    `path` now, or the whole file when `symbol` is None; None when the function (or the file) is
    gone or unreadable."""
    analyzed = _analyze(path, LizardAnalyzer(nesting=True, cognitive=True))
    if analyzed is None:
        return None
    _, now = analyzed
    if symbol is None:
        return 1, {FILE_LABEL: now.nloc}
    same_name = _by_name(now.functions).get(symbol, [])
    if not 0 <= occurrence < len(same_name):
        return None
    func = same_name[occurrence]
    return func.start, {label: getattr(func, attr) for _, label, attr in METRICS}
