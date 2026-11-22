import keyring
import pytest
from shadetree_ai_plugins_common import secrets


@pytest.fixture(autouse=True)
def in_memory_keyring(monkeypatch):
    ring: dict[tuple[str, str], str] = {}

    class MemoryKeyring(keyring.backend.KeyringBackend):
        priority = 1  # type: ignore[assignment]

        def get_password(self, service, username):
            return ring.get((service, username))

        def set_password(self, service, username, password):
            ring[(service, username)] = password

        def delete_password(self, service, username):
            ring.pop((service, username), None)

    monkeypatch.setattr(secrets, "_secure_backend", lambda: MemoryKeyring())
    yield


def test_set_get_delete_roundtrip():
    secrets.set_secret("demo", "api-key", "s3cr3t")
    assert secrets.get_secret("demo", "api-key") == "s3cr3t"
    secrets.delete_secret("demo", "api-key")
    assert secrets.get_secret("demo", "api-key") is None


# --- macOS: real `/usr/bin/security`, but only ever against a throwaway keychain ---

import subprocess
import sys

mac_only = pytest.mark.skipif(sys.platform != "darwin", reason="macOS Keychain only")


@pytest.fixture
def mac_backend(tmp_path):
    keychain = str(tmp_path / "test.keychain-db")
    for args in (["create-keychain", "-p", "pw", keychain],
                 ["set-keychain-settings", keychain],
                 ["unlock-keychain", "-p", "pw", keychain]):
        subprocess.run(["/usr/bin/security", *args], check=True, capture_output=True)
    yield secrets._MacSecurityCli(keychain)
    subprocess.run(["/usr/bin/security", "delete-keychain", keychain], capture_output=True)


@mac_only
def test_mac_roundtrip_update_delete(mac_backend):
    assert mac_backend.get_password("svc", "acct") is None
    mac_backend.set_password("svc", "acct", "first")
    assert mac_backend.get_password("svc", "acct") == "first"
    mac_backend.set_password("svc", "acct", "second")  # update path, must not prompt
    assert mac_backend.get_password("svc", "acct") == "second"
    mac_backend.delete_password("svc", "acct")
    assert mac_backend.get_password("svc", "acct") is None
    with pytest.raises(keyring.errors.PasswordDeleteError):
        mac_backend.delete_password("svc", "acct")


@mac_only
def test_mac_stores_json_and_unicode_exactly(mac_backend):
    blob = '{"type":"service_account","private_key":"-----BEGIN\\nX\\n-----END","n":"café ✓"}'
    mac_backend.set_password("svc", "json", blob)
    assert mac_backend.get_password("svc", "json") == blob


@mac_only
def test_mac_rejects_unquotable_identifiers(mac_backend):
    for bad in ('a"b', "a\\b", "a\nb", ""):
        with pytest.raises(ValueError):
            mac_backend.set_password("svc", bad, "v")


@mac_only
def test_mac_secret_never_in_argv(mac_backend, monkeypatch):
    seen: list[list[str]] = []
    real = subprocess.run

    def spy(cmd, *a, **kw):
        seen.append(list(cmd))
        return real(cmd, *a, **kw)

    monkeypatch.setattr(subprocess, "run", spy)
    mac_backend.set_password("svc", "acct", "hunter2-secret")
    assert seen and not any("hunter2" in part or "hunter2".encode().hex() in part
                            for cmd in seen for part in cmd)


@mac_only
def test_default_backend_on_mac_is_security_cli(monkeypatch):
    monkeypatch.undo()  # drop the autouse in-memory override
    assert isinstance(secrets._secure_backend(), secrets._MacSecurityCli)
