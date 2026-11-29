"""Hand the end-of-turn summary to code-guard's mod, which shows it as a toast instead of in chat.

The mod (`hooks/register.tsx`) hooks `classic.Stop`, which runs above this plugin's Stop command
hook. Before letting the hook run it writes `state/toast/<session id>.json` as `{"asked": <ms>}`;
after, it toasts the `text` this module put there under the same `asked`. With no fresh ask (no
mod running: Claude Desktop, Cowork, mods turned off) the summary goes to chat instead.
"""

from __future__ import annotations

import time
from pathlib import Path

from .home import data_dir, prune_stale, read_json, write_json_atomic
from .session import safe_id

_FRESH_S = 120


def toast_dir() -> Path:
    d = data_dir("state") / "toast"
    d.mkdir(exist_ok=True)
    return d


def toast_path(session_id: str) -> Path:
    return toast_dir() / f"{safe_id(session_id)}.json"


def hand_off(
    session_id: str, text: str, summary: dict | None = None, now: float | None = None
) -> bool:
    """Give `text`, and `summary` for the mod to draw, to the mod if it asked this turn; False
    means show it in chat instead."""
    path = toast_path(session_id)
    ask = read_json(path)
    asked = ask.get("asked") if isinstance(ask, dict) else None
    if not isinstance(asked, (int, float)) or "text" in ask:
        return False
    if abs((time.time() if now is None else now) - asked / 1000) > _FRESH_S:
        return False
    write_json_atomic(path, {"asked": asked, "text": text, "summary": summary})
    return True


def prune(now: float | None = None) -> None:
    """Drop toast files untouched for a week (sessions that ended)."""
    prune_stale(toast_dir().glob("*.json"), now)
