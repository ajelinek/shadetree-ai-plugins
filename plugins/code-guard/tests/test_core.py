import json

from shadetree_ai_plugins_code_guard import session
from shadetree_ai_plugins_code_guard.config import deep_merge, effective, load_config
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


def test_load_defaults_and_layers(project, monkeypatch):
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings == []
    (project / ".claude" / "code-guard.toml").write_text(
        'level = "strict"\n[checks.complexity.ccn]\nwarn = 3\nbogus = 1\n'
    )
    (project / ".claude" / "code-guard.local.toml").write_text(
        "[checks.complexity.ccn]\nerror = 7\n"
    )
    cfg, warnings = load_config(project)
    ccn = cfg["checks"]["complexity"]["ccn"]
    assert cfg["level"] == "strict" and ccn["warn"] == 3 and ccn["error"] == 7
    assert any("bogus" in w for w in warnings)
    monkeypatch.setenv("CODE_GUARD_LEVEL", "off")
    assert load_config(project)[0]["level"] == "off"


def test_bad_toml_is_a_warning_not_an_error(project):
    (project / ".claude" / "code-guard.toml").write_text("level = [")
    cfg, warnings = load_config(project)
    assert cfg["level"] == "warn" and warnings


def test_language_and_path_overrides(project):
    (project / ".claude" / "code-guard.toml").write_text(
        "[languages.python.checks.complexity.ccn]\nwarn = 4\n"
        '[[paths]]\nglob = "scripts/**"\nlevel = "info"\n'
    )
    cfg, _ = load_config(project)
    assert effective(cfg, "src/a.py")["checks"]["complexity"]["ccn"]["warn"] == 4
    assert effective(cfg, "src/a.ts")["checks"]["complexity"]["ccn"]["warn"] == 10
    assert effective(cfg, "scripts/x.py")["level"] == "info"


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
