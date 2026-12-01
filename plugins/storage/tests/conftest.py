"""Keep every test out of the real ~/.ai-shared-state root."""

from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path) -> Path:
    """A fresh AI_SHARED_STATE_HOME root for each test."""
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("AI_SHARED_STATE_HOME", str(root))
    return root
