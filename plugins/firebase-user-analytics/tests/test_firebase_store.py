import json
import sqlite3
import stat
from datetime import UTC, datetime, timedelta

import pytest
from fua_helpers import raw
from shadetree_ai_plugins_firebase_user_analytics import analytics, firebase, registry
from shadetree_ai_plugins_firebase_user_analytics.store import Store

NOW = datetime(2026, 11, 20, tzinfo=UTC)


def ms(days_ago):
    return str(int((NOW - timedelta(days=days_ago)).timestamp() * 1000))


RAW = [
    raw("a", "A@Acme.com", ["password"], created=ms(200), login=ms(1), emailVerified=True),
    raw("b", "b@acme.com", ["google.com", "password"], created=ms(100), login=ms(20)),
    raw("c", "c@gmail.com", ["google.com"], created=ms(50), login=ms(100), disabled=True),
    raw("d", "d@gmail.com", ["apple.com"], created=ms(5)),
    raw("e", None, [], created=ms(3), login=ms(3)),
    raw("f", None, [], created=ms(3), phoneNumber="+15550001111", mfaInfo=[{"x": 1}]),
]


@pytest.fixture
def store():
    s = Store()
    users = [u for u in map(firebase.normalize_user, RAW) if u]
    s.replace_users("acme", "acme-prod", users, False, analytics.snapshot,
                    fetched_at="2026-11-19T00:00:00Z")
    yield s
    s.close()


def test_normalize_drops_sensitive_fields_and_derives():
    user = firebase.normalize_user(raw(
        "x", "Bob@Example.COM", passwordHash="HASH", salt="SALT", photoUrl="http://p",
        customAttributes='{"admin":true}', lastRefreshAt="2026-11-01T10:00:00.123Z"))
    assert user["email"] == "bob@example.com" and user["email_domain"] == "example.com"
    assert user["last_refresh_at"] == "2026-11-01T10:00:00Z"
    dumped = json.dumps(user)
    for secret in ("HASH", "SALT", "http://p", "admin"):
        assert secret not in dumped


def test_normalize_provider_fallbacks():
    assert firebase.normalize_user(raw("a", None, []))["first_provider"] == "anonymous"
    phone = firebase.normalize_user(raw("a", None, [], phoneNumber="+1"))
    assert phone["first_provider"] == "phone"
    assert firebase.normalize_user(raw("a", "x@y.com", []))["first_provider"] == "password"
    assert firebase.normalize_user({"email": "x@y.com"}) is None


def test_db_and_dir_are_private(store):
    assert stat.S_IMODE(store.path.stat().st_mode) == 0o600
    assert stat.S_IMODE(store.path.parent.stat().st_mode) == 0o700


def test_by_domain(store):
    out = analytics.by_domain(store.db, "acme", "", [], top=2, now=NOW)
    names = [d["domain"] for d in out["domains"]]
    # three-way tie at 2 users each; ties break alphabetically, '(no email)' first
    assert names == ["(no email)", "acme.com"] and out["other"] == {"domains": 1, "users": 2}
    acme = out["domains"][1]
    assert acme["users"] == 2 and acme["active30d"] == 2 and out["matched"] == 6


def test_by_provider_counts_first_and_linked(store):
    out = analytics.by_provider(store.db, "acme", "", [])
    first = {p["provider"]: p["users"] for p in out["byFirstProvider"]}
    assert first["google.com"] == 2 and first["password"] == 1 and first["anonymous"] == 1
    assert out["byAnyLinkedProvider"]["password"] == 2  # a (first) and b (second)
    assert out["usersWithMultipleProviders"] == 1


def test_activity_buckets_and_signups(store):
    out = analytics.activity(store.db, "acme", "", [], now=NOW)
    assert out["buckets"] == {"within_1d": 1, "within_7d": 1, "within_30d": 1, "within_90d": 0,
                              "older_than_90d": 1, "never": 2}
    assert out["activeWithin"] == {"1d": 1, "7d": 2, "30d": 3, "90d": 3}
    weekly = analytics.activity(store.db, "acme", "", [], signup_grain="month",
                                signup_days=60, now=NOW)
    assert sum(s["users"] for s in weekly["signups"]["series"]) == 4


def test_filters(store):
    def count(**f):
        where, params = analytics.build_where(f, now=NOW)
        return analytics.account_state(store.db, "acme", where, params)["matched"]

    assert count(domain="@Gmail.com") == 2
    assert count(provider="google.com") == 2
    assert count(inactive_for_days=90) == 3  # c (100d) plus two never-signed-in
    assert count(active_within_days=30) == 3
    assert count(never_signed_in=True) == 2
    assert count(disabled=True) == 1 and count(anonymous=True) == 1 and count(mfa=True) == 1
    assert count(domain="acme.com", active_within_days=7) == 1


def test_bad_filters_rejected():
    for bad in ({"nope": 1}, {"active_within_days": -1}, {"active_within_days": "7"}):
        with pytest.raises(analytics.FilterError):
            analytics.build_where(bad)
    with pytest.raises(analytics.FilterError):
        analytics.build_where({}, basis="x")


def test_account_state(store):
    out = analytics.account_state(store.db, "acme", "", [])
    assert out["disabled"] == 1 and out["anonymous"] == 1 and out["mfaEnrolled"] == 1
    assert out["noEmail"] == 2 and out["emailUnverified"] == 3 and out["withPhone"] == 1


def test_refresh_replaces_users_and_appends_history(store):
    fresh = [firebase.normalize_user(raw("z", "z@new.com", created=ms(1), login=ms(1)))]
    prev = store.replace_users("acme", "acme-prod", fresh, False, analytics.snapshot)
    assert prev == 6
    assert analytics.account_state(store.db, "acme", "", [])["matched"] == 1
    assert store.db.execute("SELECT COUNT(*) FROM user_providers").fetchone()[0] == 1
    snaps = store.history("acme")
    assert [s["users"] for s in snaps] == [1, 6]
    dumped = json.dumps(snaps)
    assert "z@new.com" not in dumped and '"uid"' not in dumped


def test_meta_reports_age_and_staleness(store):
    meta = store.meta("acme", now=NOW)
    assert meta["ageHours"] == 24.0 and meta["stale"] is False and meta["userCount"] == 6
    assert store.meta("acme", now=NOW + timedelta(days=8))["stale"] is True
    assert store.meta("nope") is None


def test_export_csv(store):
    where, params = analytics.build_where({"domain": "acme.com"}, now=NOW)
    path, rows = analytics.export_csv(store.db, "acme", where, params, ["email", "providers"],
                                      now=NOW)
    assert rows == 2 and stat.S_IMODE(path.stat().st_mode) == 0o600
    lines = path.read_text().splitlines()
    assert lines[0] == "email,providers" and "b@acme.com,google.com|password" in lines
    again, _ = analytics.export_csv(store.db, "acme", where, params, None, now=NOW)
    assert again != path  # same second: never overwrites, takes a suffix
    with pytest.raises(analytics.FilterError):
        analytics.export_csv(store.db, "acme", "", [], ["passwordHash"])


def test_export_neutralises_formula_cells(store):
    store.db.execute("UPDATE users SET display_name='=HYPERLINK(\"x\")' WHERE uid='a'")
    path, _ = analytics.export_csv(store.db, "acme", "", [], ["display_name"], now=NOW)
    assert "'=HYPERLINK" in path.read_text()


def test_data_lives_in_the_plugin_home_layout(store, home):
    assert store.path == home / "state" / "users.sqlite3"
    assert store.db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert stat.S_IMODE((home / "state").stat().st_mode) == 0o700
    assert not (home / "cache").exists()
    where, params = analytics.build_where({}, now=NOW)
    path, _ = analytics.export_csv(store.db, "acme", where, params, None, now=NOW)
    assert path.parent == home / "state" / "exports"


def _legacy_db(path, marker):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.execute(f"CREATE TABLE {marker} (x)")
    db.commit()
    db.close()


def _tables(path):
    db = sqlite3.connect(path)
    try:
        return {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    finally:
        db.close()


def test_store_does_not_migrate_on_open(home):
    _legacy_db(home / "cache" / "cache.db", "marker")
    Store().close()
    assert (home / "cache" / "cache.db").exists()


def test_legacy_cache_db_moves_to_state_with_sidecars_once(home):
    _legacy_db(home / "cache" / "cache.db", "v020")
    (home / "cache" / "cache.db-wal").write_bytes(b"")
    _legacy_db(home / "cache.db", "v01")  # older flat layout, also present
    (home / "cache.db-wal").write_bytes(b"old")
    (home / "exports").mkdir()
    (home / "exports" / "old.csv").write_text("email\n")
    report = registry.migrate_legacy_layout()
    db = home / "state" / "users.sqlite3"
    assert "v020" in _tables(db) and (home / "state" / "users.sqlite3-wal").read_bytes() == b""
    assert not (home / "cache").exists()  # emptied cache/ is removed
    # The older flat database never overwrites or mixes with the migrated one.
    assert (home / "cache.db").exists() and (home / "cache.db-wal").read_bytes() == b"old"
    assert (home / "state" / "exports" / "old.csv").read_text() == "email\n"
    assert not (home / "exports").exists() and report
    assert registry.migrate_legacy_layout() == []


def test_pre_020_flat_cache_db_moves_to_state(home):
    _legacy_db(home / "cache.db", "v01")
    registry.migrate_legacy_layout()
    assert not (home / "cache.db").exists()
    s = Store()
    try:
        assert s.path == home / "state" / "users.sqlite3" and "v01" in _tables(s.path)
    finally:
        s.close()
