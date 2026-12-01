"""Keep every test out of the real plugin home.

`server` calls `get_logger` at import,
before any fixture runs, so the plugin home root is pointed at a throwaway
directory at collection time; each test then gets its own root.
"""

import os
import tempfile
from pathlib import Path

import pytest

os.environ["AI_SHARED_STATE_HOME"] = tempfile.mkdtemp(prefix="career-navigator-tests-")


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path) -> Path:
    """A fresh AI_SHARED_STATE_HOME root for each test."""
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("AI_SHARED_STATE_HOME", str(root))
    return root
