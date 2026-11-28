import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from shadetree_ai_plugins_common import secrets  # noqa: E402


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    """Fresh plugin home and an empty in-memory keychain for every test.

    On macOS the shared secrets module talks to `/usr/bin/security` directly,
    so patching `keyring.get_keyring` alone would reach the real keychain.
    """
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path / ".shadetree-ai-plugins"))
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
