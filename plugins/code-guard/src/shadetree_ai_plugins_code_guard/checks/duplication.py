"""Cross-file duplicate-code detection on the files touched this turn.

Detects exact duplicates after whitespace normalization, ignoring blank lines, comment-only
lines and punctuation-only lines. Renamed-variable copies are not detected yet.
"""

from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

import lizard

from .. import gitutil
from ..pathglob import matches
from .base import Finding, ignored

if TYPE_CHECKING:
    from ..context import Context

_COMMENT = ("//", "#", "*", "/*", "--", "'''", '"""', "<!--")
_TRIVIAL = re.compile(r"^[\s{}()\[\];,]*$|^(end|else|else:|try:|finally:|begin|do)$")
_TOKEN = re.compile(r"\w+|[^\s\w]")
_MAX_OCCURRENCES = 100  # windows seen this often are boilerplate
_MAX_BLOCKS_PER_FILE = 20
_TIME_BUDGET_S = 20.0


@dataclass
class _Source:
    rel: str
    lines: list[str]  # raw lines, for ignore markers
    sig: list[tuple[int, str]]  # (1-based line number, normalized text)
    keys: list[int]  # hash of each `window`-line run of `sig`, by start index


def _significant(text: str) -> tuple[list[str], list[tuple[int, str]]]:
    raw = text.splitlines()
    sig: list[tuple[int, str]] = []
    for number, line in enumerate(raw, 1):
        norm = " ".join(line.split())
        if not norm or norm.startswith(_COMMENT) or _TRIVIAL.match(norm):
            continue
        sig.append((number, norm))
    return raw, sig


def _window_keys(sig: list[tuple[int, str]], window: int) -> list[int]:
    return [hash(tuple(t for _, t in sig[i : i + window])) for i in range(len(sig) - window + 1)]


def _enumerate(ctx: Context, dup_cfg: dict[str, Any]) -> list[Path]:
    names = gitutil.list_files(ctx.root)
    if names is None:
        names = []
        for dirpath, dirnames, filenames in os.walk(ctx.root):
            dirnames[:] = [d for d in dirnames if d not in {".git", "node_modules", ".venv"}]
            names += [(Path(dirpath) / f).relative_to(ctx.root).as_posix() for f in filenames]
    scope = ctx.cfg["scope"]
    paths = []
    for rel in names:
        if matches(rel, scope["exclude"]) or not matches(rel, scope["include"]):
            continue
        if lizard.get_reader_for(rel) is None or not _checked(ctx, ctx.root / rel):
            continue  # a file a `paths` rule turns duplication off for doesn't use up the cap
        paths.append(ctx.root / rel)
        if len(paths) >= int(dup_cfg["max_project_files"]):
            break
    return paths


def _file_cfg(ctx: Context, path: Path) -> dict[str, Any] | None:
    """`path`'s duplication settings after its language override and `paths` rule, or None when
    they turn duplication off for it. `compare_scope` and `max_project_files` are per run, so
    only their top-level values count."""
    eff = ctx.eff(path)
    dup = eff["checks"]["duplication"]
    return dup if eff.get("level") != "off" and dup.get("enabled", True) else None


def _checked(ctx: Context, path: Path) -> bool:
    return _file_cfg(ctx, path) is not None


class DuplicationCheck:
    name = "duplication"
    phase = "turn"

    def run(self, ctx: Context, files: list[Path]) -> list[Finding]:
        dup_cfg = ctx.cfg["checks"]["duplication"]
        if not dup_cfg.get("enabled", True):
            return []
        started = time.monotonic()
        touched = {p.resolve() for p in files if ctx.in_scope(p)}
        cfgs = {ctx.rel(p): c for p in touched if (c := _file_cfg(ctx, p)) is not None}
        touched = {p for p in touched if ctx.rel(p) in cfgs}
        if not touched:
            return []
        if dup_cfg["compare_scope"] == "touched":
            corpus = sorted(touched)
        else:
            corpus = sorted({p.resolve() for p in _enumerate(ctx, dup_cfg)} | touched)
        # Index at the smallest `min_lines` of any touched file; each file's own settings then
        # decide which of its matches are long enough to report.
        window = min(int(c["min_lines"]) for c in cfgs.values())
        sources: list[_Source] = []
        for path in corpus:
            if not ctx.in_scope(path) or not _checked(ctx, path):
                continue
            try:
                raw, sig = _significant(path.read_text(encoding="utf-8", errors="ignore"))
            except OSError:
                continue
            if len(sig) >= window:
                sources.append(_Source(ctx.rel(path), raw, sig, _window_keys(sig, window)))
        index: dict[int, list[tuple[int, int]]] = {}
        for sid, src in enumerate(sources):
            for i, key in enumerate(src.keys):
                index.setdefault(key, []).append((sid, i))
        findings: list[Finding] = []
        for sid, src in enumerate(sources):
            if src.rel not in cfgs:
                continue
            if time.monotonic() - started > _TIME_BUDGET_S:
                ctx.warnings.append("duplication scan stopped early (time budget)")
                break
            findings += self._file_findings(sid, sources, index, window, cfgs)
        return findings

    def _file_findings(
        self,
        sid: int,
        sources: list[_Source],
        index: dict[int, list[tuple[int, int]]],
        window: int,
        cfgs: dict[str, dict[str, Any]],
    ) -> list[Finding]:
        """Matches in touched file `sid`, judged by its own settings (`cfgs[rel]`)."""
        src = sources[sid]
        dup_cfg = cfgs[src.rel]
        min_lines = int(dup_cfg["min_lines"])
        runs: dict[tuple[int, int], list[int]] = {}  # (other sid, offset) -> window starts
        for i, key in enumerate(src.keys):
            hits = index.get(key, [])
            if len(hits) > _MAX_OCCURRENCES:
                continue
            for osid, j in hits:
                if (osid, j) == (sid, i):
                    continue
                other = sources[osid]
                if osid == sid:
                    if dup_cfg["ignore_same_file"] or j < i or j - i < min_lines:
                        continue
                elif cfgs.get(other.rel) == dup_cfg and other.rel < src.rel:
                    continue  # same settings, so reported from the other file's side
                if [t for _, t in other.sig[j : j + window]] != [
                    t for _, t in src.sig[i : i + window]
                ]:
                    continue  # hash collision
                runs.setdefault((osid, j - i), []).append(i)
        out: list[Finding] = []
        for (osid, offset), starts in sorted(runs.items(), key=lambda kv: kv[1][0]):
            other = sources[osid]
            for first, last in _merge(starts):
                size = last - first + window
                if size < min_lines:
                    continue
                tokens = sum(len(_TOKEN.findall(t)) for _, t in src.sig[first : first + size])
                if tokens < int(dup_cfg["min_tokens"]):
                    continue
                a0, a1 = src.sig[first][0], src.sig[first + size - 1][0]
                b0, b1 = other.sig[first + offset][0], other.sig[first + offset + size - 1][0]
                if ignored(src.lines, a0):
                    continue
                out.append(
                    Finding(
                        check=self.name,
                        path=src.rel,
                        line=a0,
                        severity="error" if size >= int(dup_cfg["error_lines"]) else "warn",
                        message=f"lines {a0}-{a1} match {other.rel}:{b0}-{b1} ({size} lines)",
                        hint="Consider extracting a shared helper.",
                        key=f"{other.rel}:{b0}",
                    )
                )
                if len(out) >= _MAX_BLOCKS_PER_FILE:
                    return out
        return out


def _merge(starts: list[int]) -> list[tuple[int, int]]:
    """Collapse consecutive window starts into (first, last) runs."""
    runs: list[tuple[int, int]] = []
    for s in sorted(starts):
        if runs and s == runs[-1][1] + 1:
            runs[-1] = (runs[-1][0], s)
        else:
            runs.append((s, s))
    return runs
