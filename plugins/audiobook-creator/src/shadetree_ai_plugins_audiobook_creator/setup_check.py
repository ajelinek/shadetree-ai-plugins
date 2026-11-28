"""Preflight: `ffmpeg` on PATH, and the Kokoro weights on disk.

The weights (~120MB across two files) are deliberately NOT bundled in this
repo. The marketplace's `source` entries are `./plugins/<name>`, so Claude
Desktop clones the whole marketplace to install any one plugin — bundling a
TTS model here would make every client installing `grilling` or
`meeting-recap` pay 120MB they will never use, taking the repo from ~600KB
to roughly 200x that. So they're fetched once, on demand, into a cache
outside the plugin directory.

That cache location matters: `~/.claude/plugins/cache/` is owned by the
client and replaced wholesale on every plugin update, so weights written
"inside the plugin" would be silently re-downloaded on each version bump.
The plugin home's `cache/models/` (`~/.shadetree-ai-plugins/audiobook-creator/`
by default, or under `SHADETREE_AI_PLUGINS_HOME`) survives updates and
uninstalls, and is somewhere a user would think to look — or delete to reclaim
the space. Weights from the pre-0.2.0 `~/.cache/audiobook-creator/models/` are
moved there once, on first resolution, so nobody re-downloads 120MB.

A failed or interrupted download is not recoverable in place: the partial
file is removed and the whole fetch is retried from scratch on the next
call. That's a deliberate simplification — this is a once-per-machine cost.
"""

from __future__ import annotations

import logging
import shutil
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path

from shadetree_ai_plugins_common import data_dir, migrate_legacy

PLUGIN_HOME = "audiobook-creator"
MODEL_FILENAME = "kokoro-v1.0.int8.onnx"
VOICES_FILENAME = "voices-v1.0.bin"
MODEL_BASE_URL = (
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
)

FFMPEG_HELP = (
    "ffmpeg is not on PATH. Install it (`brew install ffmpeg` on macOS, "
    "`apt install ffmpeg` on Debian/Ubuntu, `winget install ffmpeg` on Windows) "
    "and try again — it is a system dependency, not something uv or pip can "
    "install into this plugin's environment."
)


class SetupError(RuntimeError):
    """Raised when the environment can't support synthesis."""


def model_dir() -> Path:
    """`<plugin home>/cache/models`, after moving any pre-0.2.0 cache into it.

    Resolved per call (not at import) so `SHADETREE_AI_PLUGINS_HOME` and HOME
    are honored; the legacy move is two stat calls once it has happened.
    """
    target = data_dir(PLUGIN_HOME, "cache") / "models"
    legacy = Path.home() / ".cache" / "audiobook-creator" / "models"
    for line in migrate_legacy([(legacy, target)]):
        logging.getLogger("shadetree-ai-plugins-audiobook-creator").info("model cache: %s", line)
    return target


def model_file() -> Path:
    return model_dir() / MODEL_FILENAME


def voices_file() -> Path:
    return model_dir() / VOICES_FILENAME


def ffmpeg_path() -> str | None:
    return shutil.which("ffmpeg")


def models_present() -> bool:
    return model_file().exists() and voices_file().exists()


def _size_mb(path: Path) -> float | None:
    if not path.exists():
        return None
    return round(path.stat().st_size / 1_000_000, 1)


def _download(url: str, dest: Path, log: Callable[[str], None]) -> None:
    partial = dest.with_name(dest.name + ".partial")
    log(f"downloading {dest.name} from {url}")
    last_pct = -1

    def report(block_num: int, block_size: int, total_size: int) -> None:
        nonlocal last_pct
        if total_size <= 0:
            return
        done = min(block_num * block_size, total_size)
        pct = done * 100 // total_size
        # Coarse steps only. This goes to a log, not a terminal, so a
        # \r-driven bar would emit thousands of lines instead of redrawing.
        if pct >= last_pct + 10 or done >= total_size:
            log(f"  {dest.name}: {pct}% ({done // 1_000_000}MB/{total_size // 1_000_000}MB)")
            last_pct = pct

    try:
        urllib.request.urlretrieve(url, partial, reporthook=report)  # noqa: S310
    except (urllib.error.URLError, OSError) as e:
        partial.unlink(missing_ok=True)
        raise SetupError(
            f"failed to download {url}: {e}. Check the network connection and call "
            "check_setup again — the partial file has been cleaned up, so a retry "
            "starts fresh."
        ) from e
    partial.replace(dest)


def ensure_models(log: Callable[[str], None]) -> None:
    """Download whichever of the two model files are missing."""
    model_dir().mkdir(parents=True, exist_ok=True)
    for dest in (model_file(), voices_file()):
        if not dest.exists():
            _download(f"{MODEL_BASE_URL}/{dest.name}", dest, log)


def setup_report(*, download: bool, log: Callable[[str], None]) -> dict:
    """Check (and optionally satisfy) both prerequisites, and describe the result."""
    ffmpeg = ffmpeg_path()

    downloaded = False
    model_error: str | None = None
    if download and not models_present():
        try:
            ensure_models(log)
            downloaded = True
        except SetupError as e:
            model_error = str(e)

    present = models_present()
    blockers = []
    if ffmpeg is None:
        blockers.append(FFMPEG_HELP)
    if not present:
        blockers.append(
            model_error
            or (
                "The Kokoro model files are not cached yet. Call check_setup with "
                "download=true to fetch them (~120MB, one time)."
            )
        )

    return {
        "ready": not blockers,
        "ffmpeg": {"found": ffmpeg is not None, "path": ffmpeg},
        "model": {
            "present": present,
            "downloaded_just_now": downloaded,
            "cache_dir": str(model_dir()),
            "files": {
                MODEL_FILENAME: _size_mb(model_file()),
                VOICES_FILENAME: _size_mb(voices_file()),
            },
        },
        "blockers": blockers,
    }
