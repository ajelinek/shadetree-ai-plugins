"""Access tokens from the user's gcloud Application Default Credentials (ADC).

Nothing is stored by this plugin: google-auth reads the ADC file that
``gcloud auth application-default login`` wrote (or GOOGLE_APPLICATION_CREDENTIALS)
and refreshes tokens in memory. A urllib transport avoids needing ``requests``.
"""

from __future__ import annotations

import json
import os
import sys
import threading
from pathlib import Path

import google.auth
import google.auth.exceptions
from google.auth import transport

from . import http

SCOPE = "https://www.googleapis.com/auth/cloud-platform"
LOGIN_COMMAND = "gcloud auth application-default login"
TOKENINFO = "https://oauth2.googleapis.com/tokeninfo"

_lock = threading.Lock()
_creds = None


class GoogleAuthError(RuntimeError):
    pass


class _Response(transport.Response):
    def __init__(self, status: int, headers: dict, data: bytes):
        self._status, self._headers, self._data = status, headers, data

    status = property(lambda self: self._status)
    headers = property(lambda self: self._headers)
    data = property(lambda self: self._data)


class _UrllibRequest(transport.Request):
    """google-auth transport on stdlib urllib; HTTP errors come back as responses."""

    def __call__(self, url, method="GET", body=None, headers=None, timeout=30, **kwargs):
        import urllib.error
        import urllib.request

        req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return _Response(resp.status, dict(resp.headers), resp.read())
        except urllib.error.HTTPError as exc:
            return _Response(exc.code, dict(exc.headers), exc.read())
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise google.auth.exceptions.TransportError(str(exc)) from None


def adc_path() -> Path | None:
    """Where ADC would be read from, or None if neither the env var nor gcloud's file exists."""
    env = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if env:
        return Path(env).expanduser() if Path(env).expanduser().is_file() else None
    base = os.environ.get("CLOUDSDK_CONFIG")
    if base:
        root = Path(base)
    elif sys.platform == "win32":
        root = Path(os.environ.get("APPDATA", "")) / "gcloud"
    else:
        root = Path.home() / ".config" / "gcloud"
    path = root / "application_default_credentials.json"
    return path if path.is_file() else None


def adc_info() -> dict:
    """Non-secret facts about the ADC file: no network, never the token or secret fields."""
    path = adc_path()
    if not path:
        return {"found": False, "setup_command": LOGIN_COMMAND}
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return {"found": True, "path": str(path), "readable": False, "setup_command": LOGIN_COMMAND}
    return {"found": True, "path": str(path), "type": data.get("type"),
            "serviceAccountEmail": data.get("client_email"),
            "quotaProjectId": data.get("quota_project_id")}


def _credentials():
    global _creds
    if _creds is None:
        try:
            _creds, _ = google.auth.default(scopes=[SCOPE])
        except google.auth.exceptions.DefaultCredentialsError:
            raise GoogleAuthError(
                f"setup_required: no gcloud Application Default Credentials. Run "
                f"`{LOGIN_COMMAND}` in your own terminal.") from None
    return _creds


def token() -> str:
    with _lock:
        creds = _credentials()
        if not creds.valid:
            try:
                creds.refresh(_UrllibRequest())
            except google.auth.exceptions.RefreshError:
                raise GoogleAuthError(
                    f"setup_required: the stored gcloud credentials were rejected or expired. "
                    f"Run `{LOGIN_COMMAND}` again in your own terminal.") from None
            except google.auth.exceptions.TransportError as exc:
                raise GoogleAuthError(f"Network error refreshing credentials: {exc}") from None
        return creds.token


def quota_project() -> str | None:
    return getattr(_credentials(), "quota_project_id", None)


def headers(project: str | None = None) -> dict[str, str]:
    """Bearer header, plus x-goog-user-project so user credentials work without a quota project."""
    out = {"Authorization": f"Bearer {token()}"}
    if project:
        out["x-goog-user-project"] = project
    return out


def principal() -> str | None:
    """Email of the signed-in principal via tokeninfo (network); None if unavailable."""
    try:
        resp = http.request("POST", TOKENINFO, form={"access_token": token()})
    except (http.HttpError, GoogleAuthError):
        return None
    return (resp.data or {}).get("email")


def clear_cache() -> None:
    global _creds
    with _lock:
        _creds = None
