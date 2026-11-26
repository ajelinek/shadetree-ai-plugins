"""Filters and server-side aggregates over the cache. Callers get counts, not user rows."""

from __future__ import annotations

import csv
import os
import re
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from . import registry
from .firebase import iso

BASES = {
    "login": "u.last_login_at",
    "activity": "NULLIF(MAX(COALESCE(u.last_login_at,''), COALESCE(u.last_refresh_at,'')), '')",
}
FLAGS = {"disabled": "u.disabled", "email_verified": "u.email_verified",
         "anonymous": "u.is_anonymous", "mfa": "u.has_mfa", "phone": "u.has_phone"}
FILTER_KEYS = {"domain", "provider", "active_within_days", "inactive_for_days",
               "never_signed_in", *FLAGS}
EXPORT_COLUMNS = ("uid", "email", "email_domain", "display_name", "providers", "created_at",
                  "last_login_at", "last_refresh_at", "disabled", "email_verified", "has_phone",
                  "has_mfa")


class FilterError(ValueError):
    pass


def _days(filters: dict, key: str) -> int | None:
    value = filters.get(key)
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise FilterError(f"{key} must be a non-negative integer number of days.")
    return value


def build_where(filters: dict[str, Any] | None, basis: str = "login",
                now: datetime | None = None) -> tuple[str, list[Any]]:
    """Translate filters to a SQL fragment over ``users u``. Raises FilterError on bad input."""
    filters = filters or {}
    if basis not in BASES:
        raise FilterError("basis must be 'login' or 'activity'.")
    unknown = set(filters) - FILTER_KEYS
    if unknown:
        raise FilterError(f"Unknown filter(s) {sorted(unknown)}; allowed: {sorted(FILTER_KEYS)}.")
    now = now or datetime.now(UTC)
    expr, clauses, params = BASES[basis], [], []
    domain = filters.get("domain")
    if domain is not None:
        domains = [domain] if isinstance(domain, str) else list(domain)
        clauses.append(f"u.email_domain IN ({','.join('?' * len(domains))})")
        params += [d.strip().lower().lstrip("@") for d in domains]
    if filters.get("provider") is not None:
        clauses.append("EXISTS (SELECT 1 FROM user_providers p WHERE p.project=u.project "
                       "AND p.uid=u.uid AND p.provider=?)")
        params.append(str(filters["provider"]))
    if (n := _days(filters, "active_within_days")) is not None:
        clauses.append(f"{expr} >= ?")
        params.append(iso(now - timedelta(days=n)))
    if (n := _days(filters, "inactive_for_days")) is not None:
        clauses.append(f"({expr} IS NULL OR {expr} < ?)")
        params.append(iso(now - timedelta(days=n)))
    if filters.get("never_signed_in") is not None:
        clauses.append(f"{expr} IS {'' if filters['never_signed_in'] else 'NOT '}NULL")
    for key, col in FLAGS.items():
        if filters.get(key) is not None:
            clauses.append(f"{col} = ?")
            params.append(int(bool(filters[key])))
    return " AND ".join(clauses), params


def _base(where: str) -> str:
    return "FROM users u WHERE u.project = ?" + (f" AND {where}" if where else "")


def _count(db: sqlite3.Connection, alias: str, where: str, params: list) -> int:
    return db.execute(f"SELECT COUNT(*) {_base(where)}", [alias, *params]).fetchone()[0]


def _pct(n: int, total: int) -> float:
    return round(100 * n / total, 1) if total else 0.0


def by_domain(db, alias, where, params, top=25, now=None) -> dict:
    now = now or datetime.now(UTC)
    cutoff = iso(now - timedelta(days=30))
    rows = db.execute(
        f"SELECT COALESCE(u.email_domain, '(no email)') AS domain, COUNT(*) AS users, "
        f"MAX(u.last_login_at) AS last_login, "
        f"SUM(u.last_login_at >= ?) AS active_30d {_base(where)} GROUP BY domain "
        f"ORDER BY users DESC, domain", [cutoff, alias, *params]).fetchall()
    total = sum(r["users"] for r in rows)
    shown = [{"domain": r["domain"], "users": r["users"], "pct": _pct(r["users"], total),
              "active30d": r["active_30d"] or 0, "lastLoginAt": r["last_login"]}
             for r in rows[:top]]
    rest = rows[top:]
    out = {"matched": total, "distinctDomains": len(rows), "domains": shown}
    if rest:
        out["other"] = {"domains": len(rest), "users": sum(r["users"] for r in rest)}
    return out


def by_provider(db, alias, where, params) -> dict:
    total = _count(db, alias, where, params)
    first = db.execute(
        f"SELECT u.first_provider AS provider, COUNT(*) AS users {_base(where)} "
        f"GROUP BY provider ORDER BY users DESC", [alias, *params]).fetchall()
    linked = db.execute(
        f"SELECT p.provider AS provider, COUNT(*) AS users FROM user_providers p "
        f"JOIN users u ON u.project=p.project AND u.uid=p.uid "
        f"WHERE u.project = ?{' AND ' + where if where else ''} GROUP BY p.provider "
        f"ORDER BY users DESC", [alias, *params]).fetchall()
    multi = db.execute(
        f"SELECT COUNT(*) FROM (SELECT p.uid FROM user_providers p JOIN users u "
        f"ON u.project=p.project AND u.uid=p.uid WHERE u.project = ?"
        f"{' AND ' + where if where else ''} GROUP BY p.uid HAVING COUNT(*) > 1)",
        [alias, *params]).fetchone()[0]
    return {"matched": total,
            "byFirstProvider": [{"provider": r["provider"], "users": r["users"],
                                 "pct": _pct(r["users"], total)} for r in first],
            "byAnyLinkedProvider": {r["provider"]: r["users"] for r in linked},
            "usersWithMultipleProviders": multi}


def activity(db, alias, where, params, basis="login", signup_grain="day", signup_days=90,
             now=None) -> dict:
    now = now or datetime.now(UTC)
    expr = BASES[basis]
    cut = {n: iso(now - timedelta(days=n)) for n in (1, 7, 30, 90)}
    rows = db.execute(
        f"SELECT CASE WHEN a IS NULL THEN 'never' WHEN a >= ? THEN 'within_1d' "
        f"WHEN a >= ? THEN 'within_7d' WHEN a >= ? THEN 'within_30d' WHEN a >= ? "
        f"THEN 'within_90d' ELSE 'older_than_90d' END AS bucket, COUNT(*) AS users "
        f"FROM (SELECT {expr} AS a {_base(where)}) GROUP BY bucket",
        [cut[1], cut[7], cut[30], cut[90], alias, *params]).fetchall()
    counts = {r["bucket"]: r["users"] for r in rows}
    order = ["within_1d", "within_7d", "within_30d", "within_90d", "older_than_90d", "never"]
    total = sum(counts.values())
    cumulative, running = {}, 0
    for key, label in zip(order[:4], ("1d", "7d", "30d", "90d"), strict=True):
        running += counts.get(key, 0)
        cumulative[label] = running
    fmt = {"day": "%Y-%m-%d", "week": "%Y-W%W", "month": "%Y-%m"}[signup_grain]
    signups = db.execute(
        f"SELECT strftime('{fmt}', u.created_at) AS period, COUNT(*) AS users "
        f"{_base(where)} AND u.created_at >= ? GROUP BY period ORDER BY period",
        [alias, *params, iso(now - timedelta(days=signup_days))]).fetchall()
    return {"matched": total, "basis": basis, "asOf": iso(now),
            "buckets": {k: counts.get(k, 0) for k in order},
            "activeWithin": cumulative,
            "signups": {"grain": signup_grain, "days": signup_days,
                        "note": "periods with zero signups are omitted",
                        "series": [{"period": r["period"], "users": r["users"]} for r in signups]}}


def account_state(db, alias, where, params) -> dict:
    row = db.execute(
        f"SELECT COUNT(*) AS total, COALESCE(SUM(u.disabled),0) AS disabled, "
        f"COALESCE(SUM(u.email IS NOT NULL AND NOT u.email_verified),0) AS unverified, "
        f"COALESCE(SUM(u.is_anonymous),0) AS anonymous, COALESCE(SUM(u.has_mfa),0) AS mfa, "
        f"COALESCE(SUM(u.has_phone),0) AS phone, COALESCE(SUM(u.email IS NULL),0) AS no_email "
        f"{_base(where)}", [alias, *params]).fetchone()
    return {"matched": row["total"], "disabled": row["disabled"],
            "emailUnverified": row["unverified"], "anonymous": row["anonymous"],
            "mfaEnrolled": row["mfa"], "withPhone": row["phone"], "noEmail": row["no_email"]}


def snapshot(db, alias, now=None) -> dict:
    """Counts-only summary stored on every refresh (no uids, no emails)."""
    where, params = "", []
    act = activity(db, alias, where, params, now=now)
    domains = by_domain(db, alias, where, params, 50)["domains"]
    return {"users": act["matched"], "domains": {d["domain"]: d["users"] for d in domains},
            "providers": {p["provider"]: p["users"] for p in
                          by_provider(db, alias, where, params)["byFirstProvider"]},
            "state": {k: v for k, v in account_state(db, alias, where, params).items()
                      if k != "matched"},
            "buckets": act["buckets"]}


def _safe_cell(value: Any) -> Any:
    # Spreadsheet formula injection: emails and display names are user-controlled.
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def export_csv(db, alias, where, params, columns: list[str] | None, now=None) -> tuple[Path, int]:
    cols = list(columns or EXPORT_COLUMNS)
    bad = [c for c in cols if c not in EXPORT_COLUMNS]
    if bad:
        raise FilterError(f"Unknown column(s) {bad}; allowed: {list(EXPORT_COLUMNS)}.")
    directory = registry.root() / "exports"
    directory.mkdir(exist_ok=True)
    directory.chmod(0o700)
    stamp = (now or datetime.now(UTC)).strftime("%Y%m%dT%H%M%SZ")
    stem = re.sub(r"[^a-z0-9_-]", "", alias.lower()) or "project"
    path, n = directory / f"{stem}-{stamp}.csv", 1
    while True:  # never overwrite: O_EXCL, with a numeric suffix on collision
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            break
        except FileExistsError:
            n += 1
            path = directory / f"{stem}-{stamp}-{n}.csv"
    select = ", ".join(
        "(SELECT group_concat(provider, '|') FROM (SELECT provider FROM user_providers p "
        "WHERE p.project=u.project AND p.uid=u.uid ORDER BY position)) AS providers"
        if c == "providers" else f"u.{c}" for c in cols)
    rows = db.execute(f"SELECT {select} {_base(where)} ORDER BY u.email, u.uid", [alias, *params])
    count = 0
    with os.fdopen(fd, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(cols)
        for row in rows:
            writer.writerow([_safe_cell(v) for v in tuple(row)])
            count += 1
    return path, count
