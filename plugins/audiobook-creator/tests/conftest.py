"""Keep every test out of the real home directory.

`server` calls `get_logger` at import, before any fixture runs, so the plugin
home is pointed at a throwaway directory at collection time. HOME itself is
left alone at collection (changing it would leak into other plugins' tests in
a repo-wide run); the legacy migration that reads `~/.cache/...` runs only from
`__main__`, never on import. Each test then gets its own HOME and plugin home.
"""

import os
import tempfile

import pytest

os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="audiobook-creator-tests-")


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path / "plugins-home"))
    return tmp_path
