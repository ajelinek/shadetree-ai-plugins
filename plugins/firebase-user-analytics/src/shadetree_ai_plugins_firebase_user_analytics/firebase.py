"""Identity Toolkit user fetch and normalisation, plus Firebase project discovery.

Only the fields the cache needs survive ``normalize_user``. Password hashes and
salts, photo URLs, custom claims and MFA details are dropped here and never reach
storage, logs or tool results.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from . import google_auth, http

BATCH_GET = "https://identitytoolkit.googleapis.com/v1/projects/{project}/accounts:batchGet"
PROJECTS = "https://firebase.googleapis.com/v1beta1/projects"
PAGE_SIZE = 1000
MAX_PAGES = 500  # 500k users; beyond this the fetch stops and says so


def iso(dt: datetime) -> str:
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _ms(value: Any) -> str | None:
    try:
        return iso(datetime.fromtimestamp(int(value) / 1000, UTC)) if value else None
    except (ValueError, OverflowError, OSError):
        return None


def _iso_str(value: Any) -> str | None:
    if not value:
        return None
    try:
        return iso(datetime.fromisoformat(str(value)))
    except ValueError:
        return None


def normalize_user(raw: dict) -> dict | None:
    uid = raw.get("localId")
    if not uid:
        return None
    email = (raw.get("email") or "").strip().lower() or None
    infos = raw.get("providerUserInfo") or []
    providers = [i["providerId"] for i in infos if i.get("providerId")]
    phone = bool(raw.get("phoneNumber"))
    if not providers:
        providers = ["phone"] if phone else ["password"] if email else ["anonymous"]
    return {
        "uid": uid,
        "email": email,
        "email_domain": email.rsplit("@", 1)[1] if email and "@" in email else None,
        "display_name": raw.get("displayName") or None,
        "providers": providers,
        "first_provider": providers[0],
        "created_at": _ms(raw.get("createdAt")),
        "last_login_at": _ms(raw.get("lastLoginAt")),
        "last_refresh_at": _iso_str(raw.get("lastRefreshAt")),
        "disabled": bool(raw.get("disabled")),
        "email_verified": bool(raw.get("emailVerified")),
        "has_phone": phone,
        "has_mfa": bool(raw.get("mfaInfo")),
        "is_anonymous": not infos and not email and not phone,
    }


def fetch_users(project_id: str) -> tuple[list[dict], bool]:
    """Page through every user. Returns (normalised users, truncated)."""
    users: list[dict] = []
    token = None
    for _ in range(MAX_PAGES):
        resp = http.request(
            "GET", BATCH_GET.format(project=project_id),
            params={"maxResults": PAGE_SIZE, "nextPageToken": token},
            headers=google_auth.headers(project_id), retries=2, timeout=60)
        data = resp.data or {}
        users += [u for u in map(normalize_user, data.get("users", [])) if u]
        token = data.get("nextPageToken")
        if not token:
            return users, False
    return users, True


def discover_projects() -> list[dict]:
    """Firebase projects visible to the signed-in account."""
    out: list[dict] = []
    token = None
    quota = google_auth.quota_project()
    while True:
        resp = http.request("GET", PROJECTS, params={"pageSize": 100, "pageToken": token},
                            headers=google_auth.headers(quota), retries=1)
        data = resp.data or {}
        out += [{"projectId": p.get("projectId"), "displayName": p.get("displayName"),
                 "state": p.get("state")} for p in data.get("results", [])]
        token = data.get("nextPageToken")
        if not token:
            return out


def probe(project_id: str) -> dict:
    """One-user fetch to prove the account can read this project's Auth users."""
    http.request("GET", BATCH_GET.format(project=project_id), params={"maxResults": 1},
                 headers=google_auth.headers(project_id), retries=1)
    return {"reachable": True}


def grant_hint(exc: http.HttpError) -> str | None:
    text = str(exc).lower()
    if exc.status == 403 or "permission" in text or "forbidden" in text:
        return ("The signed-in account lacks access. Grant it 'Firebase Authentication Viewer' "
                "on the Firebase project (IAM), and check the Identity Toolkit API is enabled. "
                "check_setup(verify=true) shows which account that is.")
    if exc.status == 404:
        return "Project not found, or Firebase Authentication is not set up on it."
    return None
