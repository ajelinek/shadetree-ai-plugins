"""Local MCP boundary for firebase-user-analytics. Judgment lives in the bundled skill."""

from __future__ import annotations

import functools
import time
from contextlib import contextmanager
from typing import Any

from fastmcp import FastMCP
from shadetree_ai_plugins_common.storage import home_status

from . import analytics, firebase, google_auth, http, registry
from .store import STALE_DAYS, Store

READ = {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True,
        "openWorldHint": True}
LOCAL = {**READ, "openWorldHint": False}
# Writes only the local cache/config/export files; never Firebase.
WRITE_LOCAL = {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True,
               "openWorldHint": False}
REFRESH = {**WRITE_LOCAL, "openWorldHint": True}
REMOVE = {**WRITE_LOCAL, "destructiveHint": True}

registry.migrate_legacy_layout()  # once per server process, before any tool runs

mcp = FastMCP(
    "shadetree-ai-plugins-firebase-user-analytics",
    instructions=(
        "Read-only Firebase Auth user analytics over a local SQLite cache. Start with "
        "check_setup. Credentials are the user's gcloud Application Default Credentials: if "
        "setup is needed, show the user the gcloud command to run in their own terminal. "
        "Aggregate tools return counts, not user rows; every result carries the cache's "
        "fetchedAt and age, so tell the user how old the data is. Nothing refreshes "
        "automatically: call refresh_users (or pass refresh=true) only when the cache is "
        "missing, stale, or the user wants fresh data. Follow the bundled "
        "firebase-user-analytics skill."),
)


@contextmanager
def _store():
    store = Store()
    try:
        yield store
    finally:
        store.close()


def _guard(fn):
    """Return structured errors instead of raising config/HTTP failures."""
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except registry.ConfigError as exc:
            return {"ok": False, "error": "config", "detail": str(exc)}
        except analytics.FilterError as exc:
            return {"ok": False, "error": "filters", "detail": str(exc)}
        except google_auth.GoogleAuthError as exc:
            detail = str(exc)
            return {"ok": False, "error": "setup_required" if detail.startswith("setup_required")
                    else "auth", "detail": detail, "setup_command": google_auth.LOGIN_COMMAND}
        except http.HttpError as exc:
            out = {"ok": False, "error": "api", "detail": str(exc)}
            if hint := firebase.grant_hint(exc):
                out["fix"] = hint
            return out
    return wrapper


def _refresh(db: Store, alias: str, project_id: str) -> dict:
    started = time.monotonic()
    users, truncated = firebase.fetch_users(project_id)
    prev = db.replace_users(alias, project_id, users, truncated, analytics.snapshot)
    out = {"alias": alias, "projectId": project_id, "users": len(users), "previousUsers": prev,
           "seconds": round(time.monotonic() - started, 1), "cache": db.meta(alias)}
    if truncated:
        out["warning"] = (f"Stopped after {firebase.MAX_PAGES * firebase.PAGE_SIZE} users; "
                          "the cache is partial.")
    return out


def _ready(db: Store, project: str | None, refresh: bool) -> tuple[str, dict]:
    """Resolve the project, refreshing if asked; return (alias, cache meta)."""
    alias, project_id = registry.resolve(project)
    if refresh:
        _refresh(db, alias, project_id)
    meta = db.meta(alias)
    if not meta:
        raise registry.ConfigError(
            f"No cached users for {alias!r}. Call refresh_users first (or pass refresh=true).")
    return alias, meta


def _wrap(result: dict, meta: dict) -> dict:
    out = {"ok": True, **result, "cache": meta}
    if meta["stale"]:
        out["warning"] = (f"Cache is {meta['ageHours']:.0f}h old (stale after {STALE_DAYS} days). "
                          "Offer refresh_users before relying on it.")
    return out


@mcp.tool(annotations=LOCAL)
def check_setup() -> dict:
    """Report credential and cache readiness without any network call.

    Shows the plugin home and whether its config.json exists and is valid, whether gcloud
    Application Default Credentials are present, the registered projects, and each
    project's cache age. Use check_setup_verify for a live check.
    """
    status = home_status(registry.PLUGIN)
    try:
        cfg = registry.load()
        with _store() as db:
            projects = [{"alias": a, "projectId": p["projectId"],
                         "cache": db.meta(a)} for a, p in sorted(cfg["projects"].items())]
    except registry.ConfigError as exc:
        return {"ok": False, "error": "config", "detail": str(exc), **status}
    adc = google_auth.adc_info()
    out: dict[str, Any] = {"ok": True, **status, "adc": adc, "projects": projects,
                           "default": cfg["default"]}
    if not adc["found"]:
        out["next"] = (f"Run `{google_auth.LOGIN_COMMAND}` in your own terminal, then "
                       "call check_setup_verify.")
    elif not projects:
        out["next"] = "No projects yet: run discover_projects, then configure_project."
    return out


@mcp.tool(annotations=READ)
@_guard
def check_setup_verify() -> dict:
    """Live check: refresh the token, name the signed-in account, and probe each project.

    Reports per registered project whether the account can read its Auth users, with a
    grant hint on failure. Makes one 1-user request per project; stores nothing.
    """
    out: dict[str, Any] = {"ok": True, "account": google_auth.principal(), "projects": {}}
    for alias, entry in sorted(registry.load()["projects"].items()):
        try:
            out["projects"][alias] = firebase.probe(entry["projectId"])
        except http.HttpError as exc:
            out["projects"][alias] = {"reachable": False, "error": str(exc),
                                      "fix": firebase.grant_hint(exc)}
    return out


@mcp.tool(annotations=READ)
@_guard
def discover_projects() -> dict:
    """List Firebase projects the signed-in gcloud account can see.

    Use the project IDs with configure_project to register the ones to analyse.
    """
    registered = {p["projectId"]: a for a, p in registry.load()["projects"].items()}
    found = firebase.discover_projects()
    for p in found:
        p["registeredAs"] = registered.get(p["projectId"])
    return {"ok": True, "projects": found, "account": google_auth.principal()}


@mcp.tool(annotations=WRITE_LOCAL)
@_guard
def configure_project(alias: str, project_id: str, make_default: bool = False) -> dict:
    """Register (or update) a Firebase project under a short alias. Local config only."""
    cfg = registry.upsert(alias, project_id, make_default)
    return {"ok": True, "default": cfg["default"], "projects": cfg["projects"]}


@mcp.tool(annotations=REMOVE)
@_guard
def remove_project(alias: str) -> dict:
    """Unregister a project and delete its cached users and history. Local data only."""
    registry.remove(alias)
    with _store() as db:
        db.forget(alias)
    return {"ok": True, "removed": alias}


@mcp.tool(annotations=LOCAL)
@_guard
def list_projects() -> dict:
    """Registered projects with each cache's fetchedAt, age, user count and staleness."""
    cfg = registry.load()
    with _store() as db:
        return {"ok": True, "default": cfg["default"],
                "projects": [{"alias": a, "projectId": p["projectId"], "cache": db.meta(a)}
                             for a, p in sorted(cfg["projects"].items())]}


@mcp.tool(annotations=REFRESH)
@_guard
def refresh_users(project: str | None = None) -> dict:
    """Re-pull every Auth user from Firebase into the local cache (read-only against Firebase).

    `project` is an alias, a registered project ID, or "all" for every registered project.
    Replaces that project's cached users and appends a counts-only history snapshot.
    Large projects take a while (1000 users per request).
    """
    with _store() as db:
        if project == "all":
            results = {}
            for alias, entry in sorted(registry.load()["projects"].items()):
                try:
                    results[alias] = _refresh(db, alias, entry["projectId"])
                except google_auth.GoogleAuthError as exc:
                    results[alias] = {"error": str(exc)}
                except http.HttpError as exc:
                    results[alias] = {"error": str(exc), "fix": firebase.grant_hint(exc)}
            return {"ok": True, "results": results}
        alias, project_id = registry.resolve(project)
        return {"ok": True, **_refresh(db, alias, project_id)}


def _aggregate(project, filters, refresh, basis, run):
    where, params = analytics.build_where(filters, basis)
    with _store() as db:
        alias, meta = _ready(db, project, refresh)
        result = run(db.db, alias, where, params)
        return _wrap({"project": alias, "filters": filters or {}, **result}, db.meta(alias))


@mcp.tool(annotations=LOCAL)
@_guard
def users_by_domain(project: str | None = None, filters: dict[str, Any] | None = None,
                    top: int = 25, refresh: bool = False) -> dict:
    """Count users per email domain (top N plus an 'other' bucket) from the cache.

    filters (all optional): domain, provider, active_within_days, inactive_for_days,
    never_signed_in, disabled, email_verified, anonymous, mfa, phone. Each domain also
    reports users active in the last 30 days and the most recent login.
    """
    return _aggregate(project, filters, refresh, "login",
                      lambda db, a, w, p: analytics.by_domain(db, a, w, p, max(1, top)))


@mcp.tool(annotations=LOCAL)
@_guard
def users_by_provider(project: str | None = None, filters: dict[str, Any] | None = None,
                      refresh: bool = False) -> dict:
    """Count users per sign-in provider (password, google.com, apple.com, phone, anonymous...).

    Reports each user once by first-linked provider, plus how many users have each provider
    linked at all (a user with two providers counts under both) and how many have several.
    Same filters as users_by_domain.
    """
    return _aggregate(project, filters, refresh, "login", analytics.by_provider)


@mcp.tool(annotations=LOCAL)
@_guard
def activity_summary(project: str | None = None, filters: dict[str, Any] | None = None,
                     basis: str = "login", signup_grain: str = "day", signup_days: int = 90,
                     refresh: bool = False) -> dict:
    """Recency buckets (1/7/30/90 days, older, never) and signups over time from createdAt.

    basis 'login' uses lastLoginAt (default); 'activity' uses the later of lastLoginAt and
    lastRefreshAt (token refresh, i.e. an active session). signup_grain: day, week or month.
    Same filters as users_by_domain.
    """
    if signup_grain not in ("day", "week", "month"):
        raise analytics.FilterError("signup_grain must be day, week or month.")
    return _aggregate(project, filters, refresh, basis, lambda db, a, w, p: analytics.activity(
        db, a, w, p, basis, signup_grain, max(1, signup_days)))


@mcp.tool(annotations=LOCAL)
@_guard
def account_state(project: str | None = None, filters: dict[str, Any] | None = None,
                  refresh: bool = False) -> dict:
    """Counts of disabled, email-unverified, anonymous, MFA-enrolled, phone and no-email users."""
    return _aggregate(project, filters, refresh, "login", analytics.account_state)


@mcp.tool(annotations=LOCAL)
@_guard
def history(project: str | None = None, limit: int = 12) -> dict:
    """Counts-only snapshots taken at each refresh (newest first) for trend questions."""
    alias, _ = registry.resolve(project)
    with _store() as db:
        return {"ok": True, "project": alias, "snapshots": db.history(alias, max(1, limit)),
                "cache": db.meta(alias)}


@mcp.tool(annotations=WRITE_LOCAL)
@_guard
def export_csv(project: str | None = None, filters: dict[str, Any] | None = None,
               columns: list[str] | None = None, basis: str = "login",
               refresh: bool = False) -> dict:
    """Write matching users to a new CSV in the plugin's exports folder (mode 0600).

    Returns only the file path, row count and cache age; the rows are not returned.
    Never overwrites. columns default to all of: uid, email, email_domain, display_name,
    providers, created_at, last_login_at, last_refresh_at, disabled, email_verified,
    has_phone, has_mfa. Same filters as users_by_domain.
    """
    where, params = analytics.build_where(filters, basis)
    with _store() as db:
        alias, meta = _ready(db, project, refresh)
        path, rows = analytics.export_csv(db.db, alias, where, params, columns)
        return _wrap({"project": alias, "path": str(path), "rows": rows,
                      "filters": filters or {}}, db.meta(alias))
