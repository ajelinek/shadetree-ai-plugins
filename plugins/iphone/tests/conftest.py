"""Point the plugin home at a temp dir before the server is imported, so its
import-time migration and logger never touch the real ~/.shadetree-ai-plugins,
and give every test its own home under tmp_path."""

import os
import tempfile

import pytest

os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="iphone-tests-")


@pytest.fixture(autouse=True)
def plugins_home(tmp_path, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path))
    return tmp_path
