"""Hook entry points. Fails open: the tool failing must never block Claude."""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TextIO

from . import outcomes, session, toast
from .checks import CHECKS, Finding
from .commands import COMMANDS
from .config import find_root, load_config
from .context import Context
from .home import NoPluginData, log_line
from .levels import action_for
from .report import append_log, format_report, format_turn_summary, turn_summary_data

EDIT_TOOLS = {"Write", "Edit", "MultiEdit"}
# Codex edits files with one tool whose input is the patch text, not a file path.
PATCH_TOOL = "apply_patch"
PATCH_TARGET = re.compile(r"^\*\*\* (Add File|Update File|Move to): (.+)$", re.MULTILINE)


def _decide(ctx: Context, findings: list[Finding]) -> dict[str, list[Finding]]:
    """Bucket findings by the action their path's effective level assigns."""
    buckets: dict[str, list[Finding]] = {"log": [], "context": [], "block": []}
    for f in findings:
        action = action_for(ctx.eff(ctx.root / f.path), f.severity)
        if action in buckets:
            buckets[action].append(f)
    return buckets


def _report(ctx: Context, findings: list[Finding], phase: str) -> str:
    report = ctx.cfg["report"]
    return format_report(findings, int(report["max_findings"]), phase, bool(report["include_hint"]))


def _log(ctx: Context, buckets: dict[str, list[Finding]], phase: str) -> None:
    log_file = ctx.cfg["report"].get("log_file")
    everything = buckets["log"] + buckets["context"] + buckets["block"]
    if log_file and everything:
        append_log(ctx.root / log_file, _report(ctx, everything, phase))


def _message(*parts: str | None) -> dict[str, Any]:
    """`{"systemMessage": <non-empty parts, one per line>}`, or `{}` when every part is empty."""
    text = "\n".join(filter(None, parts))
    return {"systemMessage": text} if text else {}


def _with_notes(ctx: Context, out: dict[str, Any]) -> dict[str, Any]:
    """Add config warnings as a user-visible `systemMessage`, next to any findings."""
    if ctx.warnings:
        out.update(_message(out.get("systemMessage"), *(f"code-guard: {w}" for w in ctx.warnings)))
    return out


def _skip_note(exc: Exception, what: str = "") -> str:
    return f"{what} skipped ({type(exc).__name__}: {exc})".lstrip()


def _guarded[T](what: str, step: Callable[[], T], default: T) -> T:
    """Run a bookkeeping step so its failure can't drop findings: log it, note it, use `default`.

    `NoPluginData` still propagates: with no home the whole hook is skipped, with one note.
    """
    try:
        return step()
    except NoPluginData:
        raise
    except Exception as exc:  # noqa: BLE001 - fail open by design
        note = _skip_note(exc, what)
        print(f"code-guard: {note}", file=sys.stderr)
        log_line(note)
        return default


def _patch_targets(patch: str) -> list[str]:
    """The files a Codex `apply_patch` leaves behind: added and updated ones, a moved one under
    its new name. Deleted files are left out."""
    targets: list[str] = []
    for kind, path in PATCH_TARGET.findall(patch):
        if kind == "Move to" and targets:
            targets[-1] = path.strip()
        else:
            targets.append(path.strip())
    return list(dict.fromkeys(targets))


def _edited_files(payload: dict[str, Any]) -> list[str]:
    """The paths an edit tool call wrote: Claude Code names one, a Codex patch any number."""
    tool, tool_input = payload.get("tool_name"), payload.get("tool_input") or {}
    if tool in EDIT_TOOLS:
        return [tool_input["file_path"]] if tool_input.get("file_path") else []
    if tool == PATCH_TOOL:
        return _patch_targets(str(tool_input.get("command") or ""))
    return []


def _edit_scope(payload: dict[str, Any]) -> tuple[Context, list[Path]] | None:
    """The config and the edited files to check, or None when there is nothing to check.
    A relative path is taken from `cwd`, where the tool ran."""
    files = _edited_files(payload)
    if not files:
        return None
    cwd = Path(payload.get("cwd") or ".")
    root = find_root(cwd)
    cfg, warnings = load_config(root)
    if cfg["level"] == "off" and not cfg.get("paths"):
        return None
    ctx = Context(root, cfg, warnings)
    paths = [p for p in (cwd / f for f in files) if ctx.in_scope(p)]
    return (ctx, paths) if paths else None


def post_edit(payload: dict[str, Any]) -> dict[str, Any] | None:
    scope = _edit_scope(payload)
    if scope is None:
        return None
    ctx, paths = scope
    sid = payload.get("session_id", "")
    for path in paths:
        session.touch(sid, str(path.resolve()))
    findings: list[Finding] = []
    for check in CHECKS:
        if check.phase == "edit":
            findings += check.run(ctx, paths)
    buckets = _decide(ctx, findings)
    _log(ctx, buckets, "edit")
    shown = buckets["context"] + buckets["block"]
    _guarded("outcomes", lambda: outcomes.track(sid, ctx, paths, "edit", shown), None)
    if not shown:
        return _with_notes(ctx, {}) or None
    text = _report(ctx, shown, "edit")
    if buckets["block"]:
        return _with_notes(ctx, {"decision": "block", "reason": text})
    context = {"hookEventName": "PostToolUse", "additionalContext": text}
    return _with_notes(ctx, {"hookSpecificOutput": context})


def stop(payload: dict[str, Any]) -> dict[str, Any] | None:
    _guarded("session prune", session.prune, None)
    _guarded("toast prune", toast.prune, None)
    sid = payload.get("session_id", "")
    touched = [Path(p) for p in session.pop(sid)]
    touched = [p for p in touched if p.is_file()]
    root = find_root(payload.get("cwd") or ".")
    cfg, warnings = load_config(root)
    if not touched:  # still report outcomes the edit hook recorded; no config notes
        return _message(_guarded("turn summary", lambda: _turn_summary(sid, cfg), "")) or None
    ctx = Context(root, cfg, warnings)
    findings: list[Finding] = []
    for check in CHECKS:
        if check.phase == "turn":
            findings += check.run(ctx, touched)
    buckets = _decide(ctx, findings)
    _log(ctx, buckets, "turn")
    shown = buckets["context"] + buckets["block"]
    _guarded("outcomes", lambda: outcomes.track(sid, ctx, touched, "turn", shown), None)
    summary = _guarded("turn summary", lambda: _turn_summary(sid, cfg), "")
    if not shown:
        return _with_notes(ctx, _message(summary)) or None
    text = _report(ctx, shown, "turn")
    if buckets["block"] and not payload.get("stop_hook_active"):
        return _with_notes(ctx, {"decision": "block", "reason": text, **_message(summary)})
    # `context` at Stop is a user-visible notice
    return _with_notes(ctx, _message(text, summary))


def _turn_summary(sid: str, cfg: dict[str, Any]) -> str:
    """This turn's flagged / fixed / silenced counts for the chat or the mod's toast; clears the
    turn's events.

    Empty when there is nothing to say, when `report.turn_summary` is `off`, or when it is
    `toast` and code-guard's mod took the text to show as a toast instead.
    """
    events = outcomes.pop_turn(sid)
    where = cfg["report"]["turn_summary"]
    if where == "off":
        return ""
    still_open = outcomes.open_count(sid)
    text = format_turn_summary(events, still_open)
    data = turn_summary_data(events, still_open)
    if text and where == "toast" and toast.hand_off(sid, text, data):
        return ""
    return text


HANDLERS = {"post-edit": post_edit, "stop": stop}


def main(
    argv: list[str] | None = None,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
) -> int:
    argv = sys.argv[1:] if argv is None else argv
    stdin, stdout, stderr = stdin or sys.stdin, stdout or sys.stdout, stderr or sys.stderr
    if argv and argv[0] in COMMANDS:
        try:
            return COMMANDS[argv[0]](argv[1:], Path.cwd(), stdout)
        except NoPluginData as exc:
            print(f"code-guard: {exc}; run it as the code-guard skill shows", file=stdout)
            return 1
    handler = HANDLERS.get(argv[0]) if argv else None
    if handler is None:
        usage = f"post-edit|stop|{'|'.join(COMMANDS)}"
        print(f"usage: python -m shadetree_ai_plugins_code_guard {usage}", file=stderr)
        return 0
    try:
        raw = stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
        result = handler(payload)
    except Exception as exc:  # noqa: BLE001 - fail open by design
        note = _skip_note(exc)
        print(f"code-guard: {note}", file=stderr)
        log_line(f"{argv[0]}: {note}")
        return 0
    if result:
        print(json.dumps(result), file=stdout)
    return 0
