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
    return tmp_path / "plugins-home" / "website-health"


def test_store_defaults_to_state_dir_in_wal_mode(tmp_path):
    from shadetree_ai_plugins_website_health.store import Store

    store = Store()
    try:
        assert store.root == _home(tmp_path) / "state"
        assert store.db_path == store.root.parent / "db" / "history.sqlite3"
        assert store.db_path.exists()
        assert store.db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    finally:
        store.close()


def test_snapshots_are_unique_atomic_json(store):
    first = store.snapshot("prod", "ga4", "report", {"a": 1})
    second = store.snapshot("prod", "ga4", "report", {"a": 2})
    assert first != second
    assert json.loads(first.read_text()) == {"a": 1}
    assert json.loads(second.read_text()) == {"a": 2}
    assert sorted(p.name for p in first.parent.iterdir()) == sorted([first.name, second.name])


@pytest.mark.parametrize("text", ["{not json", "[1, 2]"])
def test_invalid_config_is_never_overwritten(tmp_path, text):
    from shadetree_ai_plugins_common.storage import ConfigError

    path = _home(tmp_path) / "config.json"
    path.parent.mkdir(parents=True)
    path.write_text(text)
    assert config.ConfigError is ConfigError
    with pytest.raises(ConfigError):
        config.upsert_site("prod", {"url": "https://example.com"})
    with pytest.raises(ConfigError):
        config.remove_site("prod")
    assert path.read_text() == text


def test_config_save_is_atomic_under_plugin_home(tmp_path):
    config.upsert_site("prod", {"url": "https://example.com"})
    path = _home(tmp_path) / "config.json"
    assert config.config_path() == path
    assert json.loads(path.read_text())["sites"]["prod"]["url"] == "https://example.com"
    assert [p.name for p in path.parent.iterdir() if p.is_file()] == ["config.json"]
