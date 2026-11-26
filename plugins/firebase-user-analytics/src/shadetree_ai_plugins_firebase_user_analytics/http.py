"""Small stdlib HTTP client. Bearer tokens and token-like form values are redacted from errors."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

USER_AGENT = "shadetree-firebase-user-analytics/0.1 (+https://github.com/ajelinek/shadetree-ai-plugins)"
DEFAULT_TIMEOUT = 30


class HttpError(RuntimeError):
    def __init__(self, message: str, status: int | None = None, body: Any = None):
        super().__init__(message)
        self.status = status
        self.body = body


@dataclass
class Response:
    status: int
    headers: dict[str, str]
    data: Any


def _redact(text: str, secrets: list[str]) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***").replace(urllib.parse.quote(secret, safe=""), "***")
    return text


def build_url(url: str, params: dict[str, Any] | None) -> str:
    pairs = [(k, str(v)) for k, v in (params or {}).items() if v is not None]
    if not pairs:
        return url
    return f"{url}{'&' if '?' in url else '?'}{urllib.parse.urlencode(pairs)}"


def _error_detail(data: Any) -> str | None:
    if isinstance(data, dict):
        err = data.get("error")
        if isinstance(err, dict):
            return str(err.get("message") or err.get("status") or err)
        for key in ("message", "error_description", "detail", "error"):
            if data.get(key):
                return str(data[key])
    if isinstance(data, str):
        return data[:300]
    return None


def _decode(raw: bytes, strict: bool = True) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        if strict:
            raise HttpError("Response was not valid JSON.") from None
        return raw.decode("utf-8", errors="replace")[:500]


def request(
    method: str,
    url: str,
    *,
    params: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    form: dict[str, Any] | None = None,
    timeout: float = DEFAULT_TIMEOUT,
    retries: int = 0,
) -> Response:
    """Send one request. ``retries`` applies only to 429/5xx/transport errors."""
    secrets = [v[7:] for v in (headers or {}).values() if v.lower().startswith("bearer ")]
    body = None
    all_headers = {"User-Agent": USER_AGENT, "Accept": "application/json", **(headers or {})}
    if form is not None:
        body = urllib.parse.urlencode(form).encode()
        all_headers["Content-Type"] = "application/x-www-form-urlencoded"
        secrets.extend(str(v) for k, v in form.items()
                       if "token" in k.lower() or "key" in k.lower())
    full_url = build_url(url, params)
    attempt = 0
    while True:
        attempt += 1
        req = urllib.request.Request(full_url, data=body, headers=all_headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return Response(resp.status, {k.lower(): v for k, v in resp.headers.items()},
                                _decode(resp.read()))
        except urllib.error.HTTPError as exc:
            data = _decode(exc.read(), strict=False)
            if (exc.code == 429 or exc.code >= 500) and attempt <= retries:
                time.sleep(min(2**attempt, 10))
                continue
            detail = _error_detail(data) or exc.reason
            message = _redact(f"HTTP {exc.code}: {detail}", secrets)
            raise HttpError(message, exc.code, data) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            if attempt <= retries:
                time.sleep(min(2**attempt, 10))
                continue
            reason = getattr(exc, "reason", exc)
            raise HttpError(_redact(f"Network error: {reason}", secrets)) from None
