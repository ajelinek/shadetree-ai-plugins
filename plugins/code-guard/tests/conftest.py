import os
import subprocess
import tempfile
from pathlib import Path

import pytest

# Before any plugin import: nothing may ever resolve to the real home.
os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="code-guard-tests-")


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch) -> Path:
    """The code-guard plugin home: `<root>/code-guard` under an isolated temp root."""
    root = tmp_path / "plugins"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    monkeypatch.delenv("CODE_GUARD_LEVEL", raising=False)
    return root / "code-guard"


@pytest.fixture
def project(tmp_path) -> Path:
    root = tmp_path / "proj"
    (root / ".claude").mkdir(parents=True)
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.name", "t"], cwd=root, check=True)
    return root
