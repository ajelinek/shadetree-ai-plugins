"""Keep every test out of the real ~/.shadetree-ai-plugins root."""

from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path) -> Path:
    """A fresh SHADETREE_AI_PLUGINS_HOME root for each test."""
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    return root
