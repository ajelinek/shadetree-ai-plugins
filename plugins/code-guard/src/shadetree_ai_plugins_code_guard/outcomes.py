"""What happened to each finding Claude was shown: fixed, silenced, or still open.

Per session, `state/sessions/<id>/pending/<sha1 of path>.<phase>.json` holds the findings shown
for one file that are not resolved yet. Each later check of that file compares: a finding that
is gone was fixed, or silenced when an ignore marker now sits on it. Every flagged / fixed /
silenced event is one record in `sessions/<id>/turn/` (read and cleared by the Stop hook for its
end-of-turn summary) and one line in `state/events.jsonl` (the history `stats` reads).

It shows a fix happened after a report, not that the report caused it.
"""

from __future__ import annotations

import itertools
import json
import math
import os
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

from .checks.base import Finding, ignored
from .checks.complexity import measure
from .home import EVENTS_MAX_BYTES, append_capped, data_dir, read_json, write_json_atomic
from .session import path_digest, session_dir

if TYPE_CHECKING:
    from .context import Context

_seq = itertools.count()


def events_path() -> Path:
    return data_dir("state") / "events.jsonl"


def _pending_dir(session_id: str) -> Path:
    return session_dir(session_id) / "pending"


def _turn_dir(session_id: str) -> Path:
    return session_dir(session_id) / "turn"


def _pending_path(session_id: str, path: Path, phase: str) -> Path:
    return _pending_dir(session_id) / f"{path_digest(str(path.resolve()))}.{phase}.json"


def _read_pending(path: Path) -> dict[str, Any]:
    """One file's pending findings by ident; empty when missing or not a JSON object."""
    data = read_json(path)
    return data if isinstance(data, dict) else {}


def _as_record(f: Finding) -> dict[str, Any]:
    return {
        "ident": f.ident,
        "check": f.check,
        "path": f.path,
        "line": f.line,
        "symbol": f.symbol,
        "severity": f.severity,
        "detail": f.message,
        "metrics": f.metrics,
        "occurrence": f.occurrence,
    }


def _values(metrics: dict[str, int]) -> str:
    return ", ".join(f"{label} {value}" for label, value in metrics.items())


def _lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return []


def _resolve(path: Path, old: dict[str, Any]) -> tuple[str, dict[str, int] | str | None]:
    """("fixed" or "silenced", what it measures now) for a finding no longer reported: the
    flagged metrics' current values, "removed" when the function is gone, or None."""
    if old.get("check") == "complexity":
        found = measure(path, old.get("symbol"), int(old.get("occurrence") or 0))
        if found is None:
            return "fixed", "removed"
        start, now = found
        after = {k: now[k] for k in old.get("metrics") or {} if k in now} or None
        return ("silenced" if ignored(_lines(path), start) else "fixed"), after
    if ignored(_lines(path), int(old.get("line") or 1)):
        return "silenced", None
    return "fixed", None


def _emit(
    session_id: str,
    root: Path,
    event: str,
    old: dict[str, Any],
    after: dict[str, int] | str | None,
) -> None:
    metrics = old.get("metrics") or {}
    record = {
        "ts": round(time.time(), 3),
        "event": event,
        "session": session_id,
        "project": str(root),
        **{k: old.get(k) for k in ("path", "check", "symbol", "line", "severity", "detail")},
        "before": _values(metrics) or old.get("detail"),
        "after": _values(after) if isinstance(after, dict) else after,
        "metrics": {
            label: [value, after.get(label) if isinstance(after, dict) else None]
            for label, value in metrics.items()
        },
    }
    name = f"{time.time_ns()}-{os.getpid()}-{next(_seq)}.json"
    write_json_atomic(_turn_dir(session_id) / name, record)
    append_capped(events_path(), json.dumps(record, sort_keys=True), EVENTS_MAX_BYTES)


def track(
    session_id: str, ctx: Context, files: list[Path], phase: str, shown: list[Finding]
) -> None:
    """Record findings newly shown for `files`, and resolve pending ones no longer shown."""
    for path in files:
        rel = ctx.rel(path)
        if rel is None:
            continue
        now = {f.ident: f for f in shown if f.path == rel}
        record = _pending_path(session_id, path, phase)
        pending = _read_pending(record)
        for ident, old in pending.items():
            if ident not in now and isinstance(old, dict):
                event, after = _resolve(path, old)
                _emit(session_id, ctx.root, event, old, after)
        keep: dict[str, Any] = {}
        for ident, f in now.items():
            if ident not in pending:
                _emit(session_id, ctx.root, "flagged", _as_record(f), None)
            keep[ident] = pending.get(ident) or _as_record(f)  # first report's values
        if keep:
            write_json_atomic(record, keep)
        else:
            record.unlink(missing_ok=True)


def pop_turn(session_id: str) -> list[dict[str, Any]]:
    """Return and clear this turn's events, oldest first (record names start with `time_ns`)."""
    d = _turn_dir(session_id)
    if not d.is_dir():
        return []
    out = []
    for path in sorted(d.glob("*.json")):  # in-flight temp files are `.<name>.tmp`, skipped
        data = read_json(path)
        if isinstance(data, dict):
            out.append(data)
        path.unlink(missing_ok=True)
    try:
        d.rmdir()
    except OSError:
        pass
    return out


def open_count(session_id: str) -> int:
    """Findings shown in this session and not resolved yet."""
    d = _pending_dir(session_id)
    if not d.is_dir():
        return 0
    return sum(len(_read_pending(p)) for p in d.glob("*.json"))


def read_events(since: float, project: str | None) -> list[dict[str, Any]]:
    """History events at or after `since`, for one project root (or every project when None)."""
    out = []
    try:
        lines = events_path().read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        ts = event.get("ts", 0) if isinstance(event, dict) else None
        if not isinstance(ts, (int, float)) or not math.isfinite(ts) or ts < since:
            continue  # not an event, or no usable timestamp
        if project is None or event.get("project") == project:
            out.append(event)
    return out
