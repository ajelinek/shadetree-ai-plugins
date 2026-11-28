import os
import subprocess
import tempfile
from pathlib import Path

import pytest

# Before any plugin import: nothing may ever resolve to the real home.
os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="code-guard-tests-")


@pytest.fixture(autouse=True)
def plugins_home(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    monkeypatch.delenv("CODE_GUARD_LEVEL", raising=False)
    return root


@pytest.fixture
def project(tmp_path) -> Path:
    root = tmp_path / "proj"
    (root / ".claude").mkdir(parents=True)
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.email", "t@example.com"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.name", "t"], cwd=root, check=True)
    return root


@pytest.fixture
def home(plugins_home) -> Path:
    """The code-guard plugin home under the isolated SHADETREE_AI_PLUGINS_HOME."""
    return plugins_home / "code-guard"
