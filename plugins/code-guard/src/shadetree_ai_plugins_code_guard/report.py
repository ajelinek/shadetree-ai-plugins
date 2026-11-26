"""Turn findings into the short text Claude (or the user) sees."""

from __future__ import annotations

import time
from pathlib import Path

from .checks.base import Finding

_FOOTER = "Silence one with a `code-guard: ignore` comment on or just above it."


def format_report(findings: list[Finding], max_findings: int, phase: str, hints: bool) -> str:
    ordered = sorted(findings, key=lambda f: (f.severity != "error", f.path, f.line))
    shown = ordered[:max_findings]
    paths = {f.path for f in ordered}
    where = f" in {next(iter(paths))}" if len(paths) == 1 else ""
    when = " (end of turn)" if phase == "turn" else ""
    noun = "finding" if len(ordered) == 1 else "findings"
    lines = [f"code-guard{when}: {len(ordered)} {noun}{where}"]
    for f in shown:
        label = f.symbol or ""
        place = f"{f.path}:{f.line}" if len(paths) > 1 else f"line {f.line}"
        who = f"{label} ({place})" if label else place
        lines.append(f"  {f.severity.upper():5}  {f.check}  {who}  {f.message}")
    if len(ordered) > len(shown):
        lines.append(f"  ... and {len(ordered) - len(shown)} more")
    if hints:
        seen: list[str] = []
        for f in shown:
            if f.hint and f.hint not in seen:
                seen.append(f.hint)
        lines += seen
    lines.append(_FOOTER)
    return "\n".join(lines)


def append_log(path: Path, text: str) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(f"## {time.strftime('%Y-%m-%d %H:%M:%S')}\n\n```\n{text}\n```\n\n")
    except OSError:
        pass
