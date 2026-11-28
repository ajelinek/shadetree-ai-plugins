import json

import pytest
from shadetree_ai_plugins_website_health import config
from shadetree_ai_plugins_website_health.store import Flag, Row


def test_site_merges_defaults_and_validates(site):
    assert site["ga4PropertyId"] == "123"
    assert site["anomalyThresholds"]["ga4.keyEvents"]["method"] == "percentChange"
    assert "ga4.conversions" not in site["anomalyThresholds"]
    with pytest.raises(config.ConfigError):
        config.upsert_site("prod", {"gscSiteUrl": "https://example.com"})  # no trailing slash
    with pytest.raises(config.ConfigError):
        config.upsert_site("prod", {"apiKey": "nope"})  # unknown keys rejected
    with pytest.raises(config.ConfigError):
        config.upsert_site("new", {"timezone": "UTC"})  # new site needs url
    assert config.upsert_site("prod", {"ga4PropertyId": "properties/456"})["ga4PropertyId"] == "456"


def test_legacy_import_renames_conversions_to_key_events(tmp_path):
    legacy = tmp_path / "legacy.json"
    legacy.write_text(json.dumps({
        "timezone": "America/New_York", "githubRepos": ["org/repo"],
        "sites": [{"name": "prod", "gscSiteUrl": "https://example.com/",
                   "ga4PropertyId": "properties/1"}],
        "anomalyThresholds": {"conversions": {"method": "percentChange", "baselineDays": 7,
                                              "warn": 0.2, "critical": 0.4}}}))
    imported = config.import_legacy(legacy)["prod"]
    assert imported["url"] == "https://example.com"
    assert imported["anomalyThresholds"]["ga4.keyEvents"]["warn"] == 0.2


def test_upsert_replaces_provisional_values(store):
    store.upsert("s", [Row("ga4.sessions", "2026-01-02", 10, provisional=True)])
    store.upsert("s", [Row("ga4.sessions", "2026-01-02", 12)])
    rows = store.series("s", "ga4.sessions")
    assert [(r["value"], r["provisional"]) for r in rows] == [(12, 0)]
    store.add_flags("s", [Flag("ga4", "2026-01-02", "thresholded")])
    assert store.flags_for("s", "2026-01-02")[0]["flag"] == "thresholded"
    store.record_call("s", "clarity")
    store.record_call("s", "clarity")
    assert store.calls_today("s", "clarity") == 2


def _home(tmp_path):
    return tmp_path / ".shadetree-ai-plugins" / "website-health"


def test_store_defaults_to_state_dir_in_wal_mode(tmp_path):
    from shadetree_ai_plugins_website_health.store import Store

    store = Store()
    try:
        assert store.root == _home(tmp_path) / "state"
        assert (store.root / "history.sqlite3").exists()
        assert store.db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    finally:
        store.close()


def test_store_moves_legacy_history_and_raw_once(tmp_path):
    import sqlite3

    from shadetree_ai_plugins_website_health.store import Store

    home = _home(tmp_path)
    home.mkdir(parents=True)
    legacy = sqlite3.connect(home / "history.sqlite3")
    legacy.execute("CREATE TABLE kv (site TEXT NOT NULL, key TEXT NOT NULL, "
                   "value TEXT NOT NULL, PRIMARY KEY (site, key))")
    legacy.execute("INSERT INTO kv VALUES ('prod', 'k', '1')")
    legacy.commit()
    legacy.close()
    (home / "raw" / "prod" / "ga4").mkdir(parents=True)
    (home / "raw" / "prod" / "ga4" / "snap.json").write_text("{}")

    store = Store()
    store.close()
    assert not (home / "history.sqlite3").exists()
    assert (home / "state" / "raw" / "prod" / "ga4" / "snap.json").exists()
    store = Store()
    try:
        assert store.get("prod", "k") == 1
    finally:
        store.close()


def test_store_never_overwrites_existing_state(tmp_path):
    from shadetree_ai_plugins_website_health.store import Store

    home = _home(tmp_path)
    (home / "state").mkdir(parents=True)
    (home / "raw").mkdir()
    (home / "state" / "raw").mkdir()
    Store().close()
    assert (home / "raw").exists()  # left in place: target already present


def test_config_save_is_atomic_under_plugin_home(tmp_path):
    config.upsert_site("prod", {"url": "https://example.com"})
    path = _home(tmp_path) / "config.json"
    assert config.config_path() == path
    assert json.loads(path.read_text())["sites"]["prod"]["url"] == "https://example.com"
    assert [p.name for p in path.parent.iterdir() if p.is_file()] == ["config.json"]


def test_project_import_source_prefers_new_names_then_legacy(tmp_path):
    root = tmp_path / "repo"
    (root / ".claude").mkdir(parents=True)
    assert config.project_import_source(root) == {}
    (root / ".claude" / "website-health-analytics.json").write_text('{"timezone": "UTC"}')
    assert config.project_import_source(root) == {"timezone": "UTC"}
    (root / ".claude" / "website-health.json").write_text(
        '{"timezone": "America/New_York", "sites": []}')
    (root / ".claude" / "website-health.local.json").write_text('{"timezone": "Europe/Paris"}')
    assert config.project_import_source(root) == {"timezone": "Europe/Paris", "sites": []}
