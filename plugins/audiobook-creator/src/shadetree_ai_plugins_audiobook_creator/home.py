"""The plugin's name in the shared home and where its model weights live.

`server` and `setup_check` both need the name, so it is defined once here.
"""

from __future__ import annotations

from pathlib import Path

from shadetree_ai_plugins_common import data_dir

PLUGIN = "audiobook-creator"
LOGGER_NAME = "shadetree-ai-plugins-audiobook-creator"
MODELS_SUBDIR = "models"


def model_dir() -> Path:
    """`<plugin home>/cache/models`, resolved per call so env changes are honored."""
    return data_dir(PLUGIN, "cache") / MODELS_SUBDIR

