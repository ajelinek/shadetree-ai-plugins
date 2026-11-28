"""Cross-platform keychain wrapper (macOS Keychain, Windows Credential
Locker, Linux Secret Service) via `keyring`, namespaced per solution.
"""

from __future__ import annotations

import subprocess
import sys

import keyring
import keyring.errors
from keyring.backend import KeyringBackend

_SERVICE_PREFIX = "shadetree-ai-plugins"
_SECURITY_CLI = "/usr/bin/security"
_ERR_NOT_FOUND = 44  # `security`: item could not be found
_ERR_DUPLICATE = 45  # `security`: item already exists


class SecretStoreError(RuntimeError):
    """The OS credential store is unavailable; no plaintext fallback is allowed."""


class _MacSecurityCli:
    """macOS Keychain through Apple's `/usr/bin/security`, not Python's own binary.

    Keychain "Always Allow" binds to the requesting program's code identity.
    Python from uv is only ad-hoc signed, so its approval is tied to one exact
    file hash and is lost on every interpreter or venv change. `security` is
    Apple-signed, so its approval survives. Items are created with `-T` so
    `security` is trusted from the start and never prompts.

    Secrets are sent hex-encoded on stdin to `security -i`, never as argv
    (visible in `ps`) and never needing shell-style quoting.
    """

    def __init__(self, keychain: str | None = None) -> None:
        # None means the user's default keychain; tests pass a throwaway one.
        self._keychain = [keychain] if keychain else []

    def _run(self, args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [_SECURITY_CLI, *args], input=stdin, capture_output=True,
            text=True, check=False, timeout=120,
        )

    def get_password(self, service: str, username: str) -> str | None:
        # -g (stderr) rather than -w: -w prints non-ASCII data as bare hex, which
        # can't be told apart from a plain secret that merely looks like hex.
        result = self._run(
            ["find-generic-password", "-s", service, "-a", username, "-g", *self._keychain])
        if result.returncode == _ERR_NOT_FOUND:
            return None
        line = next((l for l in result.stderr.splitlines() if l.startswith("password: ")), None)
        if result.returncode != 0 or line is None:
            raise RuntimeError("security find-generic-password failed")
        value = line.removeprefix("password: ")
        if value.startswith("0x"):  # binary / non-ASCII: `0xHEX  "escaped"`
            return bytes.fromhex(value[2:].split()[0]).decode()
        return value[1:-1]  # printable: `"value"`

    def set_password(self, service: str, username: str, password: str) -> None:
        if self._add(service, username, password, update=False) == _ERR_DUPLICATE:
            # No -T here: changing an existing item's access list opens a dialog.
            if self._add(service, username, password, update=True) != 0:
                raise RuntimeError("security add-generic-password -U failed")
        elif self.get_password(service, username) != password:
            raise RuntimeError("security add-generic-password failed")

    def _add(self, service: str, username: str, password: str, *, update: bool) -> int:
        words = ["add-generic-password", *(["-U"] if update else ["-T", _SECURITY_CLI]),
                 "-s", service, "-a", username, "-X", password.encode().hex(), *self._keychain]
        if any(not word or any(c in word for c in '"\\\n\r') for word in words):
            raise ValueError("Unsupported character in keychain argument.")
        return self._run(["-i"], stdin=" ".join(f'"{w}"' for w in words) + "\n").returncode

    def delete_password(self, service: str, username: str) -> None:
        result = self._run(
            ["delete-generic-password", "-s", service, "-a", username, *self._keychain])
        if result.returncode == _ERR_NOT_FOUND:
            raise keyring.errors.PasswordDeleteError("Password not found")
        if result.returncode != 0:
            raise RuntimeError("security delete-generic-password failed")


def _secure_backend() -> KeyringBackend | _MacSecurityCli:
    """Select only OS-backed stores, including when keyring uses a chainer."""
    if sys.platform == "darwin":
        return _MacSecurityCli()
    backend = keyring.get_keyring()
    is_chainer = type(backend).__module__ == "keyring.backends.chainer"
    candidates = backend.backends if is_chainer else [backend]
    approved = {
        ("keyring.backends.macOS", "Keyring"),
        ("keyring.backends.Windows", "WinVaultKeyring"),
        ("keyring.backends.SecretService", "Keyring"),
        ("keyring.backends.kwallet", "DBusKeyring"),
        ("keyring.backends.kwallet", "DBusKeyringKWallet4"),
    }
    for candidate in candidates:
        if (type(candidate).__module__, type(candidate).__name__) in approved:
            return candidate
    raise SecretStoreError(
        "No supported OS keychain is available. Unlock or configure your OS store."
    )


def _service(namespace: str) -> str:
    return f"{_SERVICE_PREFIX}:{namespace}"


def get_secret(namespace: str, key: str) -> str | None:
    try:
        return _secure_backend().get_password(_service(namespace), key)
    except Exception:
        # Backends may include credentials in exception text. Never relay it.
        raise SecretStoreError(
            "Cannot read the OS keychain. Check that it is available and unlocked."
        ) from None


def set_secret(namespace: str, key: str, value: str) -> None:
    try:
        _secure_backend().set_password(_service(namespace), key, value)
    except Exception:
        raise SecretStoreError(
            "Cannot save to the OS keychain. No plaintext file was written."
        ) from None


def delete_secret(namespace: str, key: str) -> None:
    try:
        _secure_backend().delete_password(_service(namespace), key)
    except keyring.errors.PasswordDeleteError:
        pass
    except Exception:
        raise SecretStoreError("Cannot remove the credential from the OS keychain.") from None
