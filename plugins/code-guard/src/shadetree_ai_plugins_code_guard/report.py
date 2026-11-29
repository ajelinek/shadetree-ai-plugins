"""Turn findings into the short text Claude (or the user) sees."""

from __future__ import annotations

import time
from pathlib import Path

from .checks.base import Finding

_FOOTER = "Silence one with a `code-guard: ignore` comment on or just above it."
_LIST_CAP = 5  # most fixes, recent outcomes or flagged files one summary lists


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


def _who(event: dict) -> str:
    return f"{event['symbol']} ({event['path']})" if event.get("symbol") else str(event["path"])


def _change(event: dict) -> str:
    after = event.get("after")
    return f"{event['before']} → {after}" if after else str(event.get("before") or "")


def _tally(events: list[dict]) -> dict[str, int]:
    counts = {"flagged": 0, "fixed": 0, "silenced": 0}
    for e in events:
        if e.get("event") in counts:
            counts[e["event"]] += 1
    return counts


def _resolved(events: list[dict]) -> list[dict]:
    return [e for e in events if e.get("event") in ("fixed", "silenced")]


def format_turn_summary(events: list[dict], still_open: int) -> str:
    """One line of counts for this turn, then each fix or silence; empty when nothing happened."""
    counts = _tally(events)
    if not any(counts.values()):
        return ""
    head = ", ".join(f"{n} {kind}" for kind, n in counts.items() if n)
    lines = [f"code-guard this turn: {head}, {still_open} still open"]
    resolved = _resolved(events)
    for e in resolved[:_LIST_CAP]:
        lines.append(f"  {e['event']:8}  {_who(e)}  {_change(e)}".rstrip())
    if len(resolved) > _LIST_CAP:
        lines.append(f"  ... and {len(resolved) - _LIST_CAP} more")
    return "\n".join(lines)


def _latest(events: list[dict]) -> list[dict]:
    """Each finding's last event this turn (flagged then fixed shows as fixed), newest first."""
    seen: dict[tuple, dict] = {}
    for e in events:
        seen.pop(key := (e.get("check"), e.get("path"), e.get("symbol")), None)
        seen[key] = e
    return list(seen.values())[::-1]


def turn_summary_data(events: list[dict], still_open: int) -> dict | None:
    """The turn summary as data for the mod to draw: counts, then each finding's latest event
    with its metrics as `[before, after]` pairs (after is None when not measured)."""
    counts = _tally(events)
    if not any(counts.values()):
        return None
    latest = _latest([e for e in events if e.get("event") in counts])
    items = [
        {
            "event": e["event"],
            "check": e.get("check"),
            "path": e.get("path"),
            "symbol": e.get("symbol"),
            "before": e.get("before"),
            "after": e.get("after"),
            "metrics": e.get("metrics") or {},
        }
        for e in latest[:_LIST_CAP]
    ]
    more = max(0, len(latest) - _LIST_CAP)
    return {**counts, "still_open": still_open, "items": items, "more": more}


def stats_data(events: list[dict], days: int, project: str | None, history: Path) -> dict:
    """What `stats` shows, as data: totals, per check, recent fixes, most-flagged files, plus
    the project they cover (None for every project) and the history file they come from."""
    counts = _tally(events)
    unresolved = max(0, counts["flagged"] - counts["fixed"] - counts["silenced"])
    checks = sorted({str(e.get("check")) for e in events})
    resolved = _resolved(events)
    flagged: dict[str, int] = {}
    for e in events:
        if e.get("event") == "flagged":
            flagged[str(e["path"])] = flagged.get(str(e["path"]), 0) + 1
    most = sorted(flagged.items(), key=lambda kv: (-kv[1], kv[0]))[:_LIST_CAP]
    return {
        "days": days,
        "totals": {**counts, "unresolved": unresolved},
        "checks": {c: _tally([e for e in events if e.get("check") == c]) for c in checks},
        "recent": [
            {
                "day": time.strftime("%Y-%m-%d", time.localtime(float(e.get("ts", 0)))),
                "event": e["event"],
                "who": _who(e),
                "change": _change(e),
            }
            for e in resolved[-_LIST_CAP:][::-1]
        ],
        "most_flagged": [{"path": path, "count": n} for path, n in most],
        "project": project,
        "history": str(history),
    }


def format_stats(data: dict, where: str) -> str:
    """`stats_data` as the `stats` command's plain text."""
    days, history = data["days"], data["history"]
    if not data["checks"]:  # one entry per check seen, so empty only when there were no events
        return f"code-guard: nothing flagged {where} in the last {days} days\nhistory: {history}"
    total = ", ".join(f"{kind} {n}" for kind, n in data["totals"].items())
    lines = [f"code-guard: last {days} days {where}", f"  {total}"]
    width = max(len(c) for c in data["checks"])
    for check, tally in data["checks"].items():
        lines.append(f"  {check:{width}}  " + ", ".join(f"{k} {n}" for k, n in tally.items()))
    if data["recent"]:
        lines.append("recent fixes:")
        for r in data["recent"]:
            lines.append(f"  {r['day']}  {r['event']:8}  {r['who']}  {r['change']}".rstrip())
    if data["most_flagged"]:
        lines.append("most flagged:")
        for m in data["most_flagged"]:
            lines.append(f"  {m['count']:3}  {m['path']}")
    lines.append(f"history: {history}")
    return "\n".join(lines)
