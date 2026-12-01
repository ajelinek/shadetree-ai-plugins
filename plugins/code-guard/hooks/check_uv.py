#!/usr/bin/env python3
"""SessionStart hook: warn (never silently auto-install) if `uv` is missing.

Given a plugin root as its one argument (`check_uv.py <root>`), it also
installs that plugin's dependencies with `uv sync --project <root>` and, if
that fails, shows uv's error once. Without it, a broken setup surfaces only
as a hook failing silently on every later tool call.

Plain stdlib only, deliberately. This runs before any plugin's own
dependencies are installed (that's the whole point — it exists to catch
the case where `uv run` in .mcp.json is about to fail), so it can't
import fastmcp, shadetree_ai_plugins_common, or anything else non-stdlib. It's
invoked directly with a bare system Python interpreter (see hooks.json),
not through `uv run`.
"""

from __future__ import annotations

import json
import platform
import shutil
import subprocess
import sys

SYNC_TIMEOUT = 50  # seconds; keep under the hook's own timeout
ERROR_TAIL = 2000  # characters of uv's error to show


def install_command() -> str:
    if platform.system() == "Windows":
        return 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"'
    return "curl -LsSf https://astral.sh/uv/install.sh | sh"


def missing_uv_message() -> str:
    return (
        "This shadetree-ai-plugins plugin needs `uv` installed to run, and it wasn't found "
        f"on PATH. Install it with:\n\n  {install_command()}\n\n"
        "Then restart Claude Desktop (or start a new session) for this plugin's "
        "tools to work. See "
        "https://docs.astral.sh/uv/getting-started/installation/ for other "
        "install options."
    )


def sync_error(uv: str, root: str) -> str | None:
    """Install the plugin's dependencies; return a message if that fails."""
    command = [uv, "sync", "--project", root, "--quiet"]
    try:
        result = subprocess.run(
            command, capture_output=True, text=True, timeout=SYNC_TIMEOUT, check=False
        )
    except subprocess.TimeoutExpired:
        detail = f"`uv sync` did not finish within {SYNC_TIMEOUT} seconds."
    else:
        if result.returncode == 0:
            return None
        output = (result.stderr or result.stdout).strip() or f"exit code {result.returncode}"
        detail = output[-ERROR_TAIL:]
    return (
        f"This shadetree-ai-plugins plugin couldn't install its dependencies, so its "
        f"hooks won't run this session.\n\n{detail}\n\n"
        f"Retry in a terminal with:\n\n  uv sync --project \"{root}\"\n\n"
        "Then start a new session."
    )


def main(argv: list[str]) -> None:
    uv = shutil.which("uv")
    if uv is None:
        message = missing_uv_message()
    elif len(argv) > 1:
        message = sync_error(uv, argv[1])
    else:
        message = None
    if message:
        print(json.dumps({"systemMessage": message}))


if __name__ == "__main__":
    try:
        main(sys.argv)
    except Exception:
        # Best-effort only: never let this hook itself surface as a session
        # error. Worst case, the plugin's own `uv run` command fails later
        # with its own native error, same as before this hook existed.
        sys.exit(0)
