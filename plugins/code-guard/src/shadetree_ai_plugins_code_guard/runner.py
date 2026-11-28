"""Hook entry points. Fails open: the tool failing must never block Claude."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, TextIO

from . import session
from .checks import CHECKS, Finding
from .commands import COMMANDS
from .config import find_root, load_config
from .context import Context
from .home import log_line, migrate_legacy_layout
from .levels import action_for
from .report import append_log, format_report

EDIT_TOOLS = {"Write", "Edit", "MultiEdit"}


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


def _with_notes(ctx: Context, out: dict[str, Any]) -> dict[str, Any]:
    """Add config warnings as a user-visible `systemMessage`, next to any findings."""
    if ctx.warnings:
        notes = [f"code-guard: {w}" for w in ctx.warnings]
        out["systemMessage"] = "\n".join(filter(None, [out.get("systemMessage"), *notes]))
    return out


def post_edit(payload: dict[str, Any]) -> dict[str, Any] | None:
    if payload.get("tool_name") not in EDIT_TOOLS:
        return None
    file_path = (payload.get("tool_input") or {}).get("file_path")
    if not file_path:
        return None
    root = find_root(payload.get("cwd") or ".")
    path = Path(file_path)
    path = path if path.is_absolute() else root / path
    cfg, warnings = load_config(root)
    ctx = Context(root, cfg, warnings)
    if cfg["level"] == "off" and not cfg.get("paths"):
        return None
    if not ctx.in_scope(path):
        return None
    session.touch(payload.get("session_id", ""), str(path.resolve()))
    findings: list[Finding] = []
    for check in CHECKS:
        if check.phase == "edit":
            findings += check.run(ctx, [path])
    buckets = _decide(ctx, findings)
    _log(ctx, buckets, "edit")
    shown = buckets["context"] + buckets["block"]
    if not shown:
        return _with_notes(ctx, {}) or None
    text = _report(ctx, shown, "edit")
    if buckets["block"]:
        return _with_notes(ctx, {"decision": "block", "reason": text})
    context = {"hookEventName": "PostToolUse", "additionalContext": text}
    return _with_notes(ctx, {"hookSpecificOutput": context})


def stop(payload: dict[str, Any]) -> dict[str, Any] | None:
    session.prune()
    touched = [Path(p) for p in session.pop(payload.get("session_id", ""))]
    touched = [p for p in touched if p.is_file()]
    if not touched:
        return None
    root = find_root(payload.get("cwd") or ".")
    cfg, warnings = load_config(root)
    ctx = Context(root, cfg, warnings)
    findings: list[Finding] = []
    for check in CHECKS:
        if check.phase == "turn":
            findings += check.run(ctx, touched)
    buckets = _decide(ctx, findings)
    _log(ctx, buckets, "turn")
    shown = buckets["context"] + buckets["block"]
    if not shown:
        return _with_notes(ctx, {}) or None
    text = _report(ctx, shown, "turn")
    if buckets["block"] and not payload.get("stop_hook_active"):
        return _with_notes(ctx, {"decision": "block", "reason": text})
    return _with_notes(ctx, {"systemMessage": text})  # `context` at Stop is a user-visible notice


HANDLERS = {"post-edit": post_edit, "stop": stop}


def main(
    argv: list[str] | None = None,
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
) -> int:
    argv = sys.argv[1:] if argv is None else argv
    stdin, stdout, stderr = stdin or sys.stdin, stdout or sys.stdout, stderr or sys.stderr
    migrate_legacy_layout()
    if argv and argv[0] in COMMANDS:
        return COMMANDS[argv[0]](argv[1:], Path.cwd(), stdout)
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
        note = f"skipped ({type(exc).__name__}: {exc})"
        print(f"code-guard: {note}", file=stderr)
        log_line(f"{argv[0]}: {note}")
        return 0
    if result:
        print(json.dumps(result), file=stdout)
    return 0
