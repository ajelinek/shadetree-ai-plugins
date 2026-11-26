"""Small git helpers. Every failure degrades to None / empty, never an exception."""

from __future__ import annotations

import subprocess
from pathlib import Path


def _run(root: Path, *args: str, timeout: float = 3.0) -> bytes | None:
    try:
        done = subprocess.run(
            ["git", *args], cwd=root, capture_output=True, timeout=timeout, check=False
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout if done.returncode == 0 else None


def show_head(root: Path, rel: str) -> str | None:
    """The committed version of `rel`, or None if untracked / no git."""
    data = _run(root, "show", f"HEAD:{rel}")
    return None if data is None else data.decode("utf-8", errors="ignore")


def list_files(root: Path) -> list[str] | None:
    """Tracked + untracked-but-not-ignored files, or None when git can't say."""
    data = _run(root, "ls-files", "-co", "--exclude-standard", "-z", timeout=10.0)
    if data is None:
        return None
    return [p for p in data.decode("utf-8", errors="ignore").split("\0") if p]
