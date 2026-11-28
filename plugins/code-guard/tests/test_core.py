import json
from pathlib import Path

from shadetree_ai_plugins_code_guard import session
from shadetree_ai_plugins_code_guard.config import (
    deep_merge,
    effective,
    load_config,
    user_config_path,
)
from shadetree_ai_plugins_code_guard.glob import matches
from shadetree_ai_plugins_code_guard.levels import action_for


def test_glob():
    assert matches("a/node_modules/b.js", ["**/node_modules/**"])
    assert matches("node_modules/b.js", ["**/node_modules/**"])
    assert matches("x/a.min.js", ["**/*.min.*"])
    assert not matches("src/a.js", ["**/*.min.*"])
    assert matches("test_a.py", ["**/test_*.py"])
    assert not matches("a/b.py", ["*.py"])  # single star stays in one directory


def test_deep_merge_maps_merge_lists_replace():
    merged = deep_merge({"a": {"x": 1, "y": 2}, "l": [1, 2]}, {"a": {"y": 3}, "l": [9]})
    assert merged == {"a": {"x": 1, "y": 3}, "l": [9]}


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))


def test_load_defaults_and_layers(project, monkeypatch):
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings == []
    write_json(
        project / ".claude" / "code-guard.json",
        {"level": "strict", "checks": {"complexity": {"ccn": {"warn": 3, "bogus": 1}}}},
    )
    write_json(
        project / ".claude" / "code-guard.local.json",
        {"checks": {"complexity": {"ccn": {"error": 7}}}},
    )
    cfg, warnings = load_config(project)
    ccn = cfg["checks"]["complexity"]["ccn"]
    assert cfg["level"] == "strict" and ccn["warn"] == 3 and ccn["error"] == 7
    assert any("bogus" in w for w in warnings)
    monkeypatch.setenv("CODE_GUARD_LEVEL", "off")
    assert load_config(project)[0]["level"] == "off"


def test_user_config_json_in_plugin_home(project, home):
    write_json(home / "config.json", {"level": "info"})
    assert user_config_path() == home / "config.json"
    assert load_config(project)[0]["level"] == "info"


def test_bad_json_or_non_object_is_a_warning_not_an_error(project):
    (project / ".claude" / "code-guard.json").write_text("{not json")
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings
    (project / ".claude" / "code-guard.json").write_text("[1, 2]")
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings


def test_language_and_path_overrides(project):
    write_json(
        project / ".claude" / "code-guard.json",
        {
            "languages": {"python": {"checks": {"complexity": {"ccn": {"warn": 4}}}}},
            "paths": [{"glob": "scripts/**", "level": "info"}],
        },
    )
    cfg, _ = load_config(project)
    assert effective(cfg, "src/a.py")["checks"]["complexity"]["ccn"]["warn"] == 4
    assert effective(cfg, "src/a.ts")["checks"]["complexity"]["ccn"]["warn"] == 10
    assert effective(cfg, "scripts/x.py")["level"] == "info"


def test_legacy_user_toml_converted_once(project, home):
    home.mkdir(parents=True)
    (home / "config.toml").write_text('level = "strict"\n[checks.complexity.ccn]\nwarn = 3\n')
    cfg, warnings = load_config(project)
    assert cfg["level"] == "strict" and cfg["checks"]["complexity"]["ccn"]["warn"] == 3
    assert json.loads((home / "config.json").read_text())["level"] == "strict"
    assert not (home / "config.toml").exists() and (home / "config.toml.migrated").is_file()
    assert any("config.toml" in w for w in warnings)
    cfg, warnings = load_config(project)  # second run is a no-op
    assert cfg["level"] == "strict" and warnings == []


def test_legacy_project_toml_converted_never_overwriting(project):
    claude = project / ".claude"
    (claude / "code-guard.toml").write_text('level = "info"\n')
    (claude / "code-guard.local.toml").write_text('level = "strict"\n')
    write_json(claude / "code-guard.local.json", {"level": "off"})
    cfg, _ = load_config(project)
    assert json.loads((claude / "code-guard.json").read_text()) == {"level": "info"}
    assert (claude / "code-guard.toml.migrated").is_file()
    # The JSON target already existed: it wins and the old TOML is left untouched.
    assert cfg["level"] == "off" and (claude / "code-guard.local.toml").is_file()


def test_bad_legacy_toml_is_left_alone(project):
    (project / ".claude" / "code-guard.toml").write_text("level = [")
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings
    assert (project / ".claude" / "code-guard.toml").is_file()
    assert not (project / ".claude" / "code-guard.json").exists()


def test_levels_and_actions_override():
    assert action_for({"level": "strict"}, "error") == "block"
    assert action_for({"level": "info"}, "warn") == "log"
    assert action_for({"level": "off"}, "error") == "none"
    assert action_for({"level": "warn", "actions": {"error": "block"}}, "error") == "block"


def test_session_touch_pop_roundtrip():
    session.touch("s1", "/a.py")
    session.touch("s1", "/a.py")
    session.touch("s1", "/b.py")
    assert session.pop("s1") == ["/a.py", "/b.py"]
    assert session.pop("s1") == []
    assert json.dumps(session.pop("never-seen")) == "[]"


def test_sessions_live_under_plugin_home_state(home, monkeypatch, tmp_path):
    monkeypatch.setenv("CODE_GUARD_STATE_DIR", str(tmp_path / "ignored"))
    session.touch("s1", "/a.py")
    assert (home / "state" / "sessions" / "s1.json").is_file()
    assert not (tmp_path / "ignored").exists()


def test_default_home_is_under_user_home(monkeypatch, tmp_path):
    monkeypatch.delenv("SHADETREE_AI_PLUGINS_HOME")
    monkeypatch.setenv("HOME", str(tmp_path / "u"))
    assert (
        session.state_dir()
        == tmp_path / "u" / ".shadetree-ai-plugins" / "code-guard" / "state" / "sessions"
    )


def test_legacy_sessions_dir_moved_once(home):
    old = home / "sessions"
    old.mkdir(parents=True)
    (old / "s1.json").write_text(json.dumps({"files": ["/a.py"], "updated": 0}))
    assert session.pop("s1") == ["/a.py"]
    assert not old.exists()
    assert session.state_dir() == home / "state" / "sessions"
