import os
import sys
import tempfile
from pathlib import Path

import pytest

# Point the plugin home at a throwaway dir before any plugin import: server.py migrates
# the legacy layout at import time, and no test may touch the real home.
os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="firebase-user-analytics-tests-")

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path):
    """Fresh HOME and plugin home so config, the database and exports never touch the real ones."""
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path / "plugins-home"))
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)
    monkeypatch.delenv("CLOUDSDK_CONFIG", raising=False)


@pytest.fixture
def home(tmp_path):
    """The firebase-user-analytics plugin home under the isolated root."""
    return tmp_path / "plugins-home" / "firebase-user-analytics"
