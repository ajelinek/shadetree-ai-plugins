"""Keep every test out of the real plugin home and the real keychain.

The plugin home root is pointed at a throwaway directory at collection time,
before any plugin import; each test then gets its own root.
"""

import os
import sys
import tempfile
from pathlib import Path

import pytest

os.environ["SHADETREE_AI_PLUGINS_HOME"] = tempfile.mkdtemp(prefix="email-domain-reputation-tests-")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from shadetree_ai_plugins_common import secrets  # noqa: E402


@pytest.fixture(autouse=True)
def plugins_home(monkeypatch, tmp_path) -> Path:
    """A fresh SHADETREE_AI_PLUGINS_HOME root for each test."""
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    return root


@pytest.fixture(autouse=True)
def memory_keyring(monkeypatch) -> dict:
    """An empty in-memory keychain for every test.

    On macOS the shared secrets module talks to `/usr/bin/security` directly,
    so patching `keyring.get_keyring` alone would reach the real keychain.
    """
    ring: dict = {}

    class MemoryKeyring:
        def get_password(self, service, username):
            return ring.get((service, username))

        def set_password(self, service, username, password):
            ring[service, username] = password

        def delete_password(self, service, username):
            ring.pop((service, username), None)

    monkeypatch.setattr(secrets, "_secure_backend", lambda: MemoryKeyring())
    return ring
