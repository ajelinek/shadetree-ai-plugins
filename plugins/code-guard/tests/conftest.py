import subprocess
from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def _isolated_state(tmp_path, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path / "home"))
    monkeypatch.delenv("CODE_GUARD_LEVEL", raising=False)


@pytest.fixture
def project(tmp_path) -> Path:
    root = tmp_path / "proj"
    (root / ".claude").mkdir(parents=True)
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.name", "t"], cwd=root, check=True)
    return root


@pytest.fixture
def home(tmp_path) -> Path:
    """The code-guard plugin home under the isolated SHADETREE_AI_PLUGINS_HOME."""
    return tmp_path / "home" / "code-guard"
