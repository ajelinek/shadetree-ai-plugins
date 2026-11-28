import json
import os
import threading
from pathlib import Path

import pytest
from shadetree_ai_plugins_code_guard import home as plugin_home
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
    assert plugin_home.config_path() == home / "config.json"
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


def test_each_touched_path_is_its_own_record(home):
    session.touch("s1", "/a.py")
    session.touch("s1", "/b.py")
    records = sorted((home / "state" / "sessions" / "s1").iterdir())
    assert len(records) == 2 and all(r.suffix == ".json" for r in records)
    assert {json.loads(r.read_text())["path"] for r in records} == {"/a.py", "/b.py"}


def test_parallel_touches_are_all_kept():
    paths = [f"/f{n}.py" for n in range(40)]
    threads = [threading.Thread(target=session.touch, args=("s1", p)) for p in paths]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(session.pop("s1")) == sorted(paths)


def test_session_id_cannot_escape_sessions_dir(home):
    session.touch("../../evil", "/a.py")
    sessions = home / "state" / "sessions"
    assert [p.parent.parent for p in sessions.rglob("*.json")] == [sessions]
    assert session.pop("../../evil") == ["/a.py"]


def test_prune_drops_stale_sessions_and_legacy_files(home):
    session.touch("old", "/a.py")
    session.touch("new", "/b.py")
    sessions = home / "state" / "sessions"
    (sessions / "legacy.json").write_text("{}")
    (sessions / "legacy.tmp").write_text("{}")
    for stale in ("old", "legacy.json", "legacy.tmp"):
        os.utime(sessions / stale, (0, 0))
    session.prune()
    assert sorted(p.name for p in sessions.iterdir()) == ["new"]


def test_sessions_live_under_plugin_home_state(home, monkeypatch, tmp_path):
    monkeypatch.setenv("CODE_GUARD_STATE_DIR", str(tmp_path / "ignored"))
    session.touch("s1", "/a.py")
    assert (home / "state" / "sessions" / "s1").is_dir()
    assert not (tmp_path / "ignored").exists()


def test_default_home_is_under_user_home(monkeypatch, tmp_path):
    monkeypatch.delenv("SHADETREE_AI_PLUGINS_HOME")
    monkeypatch.setenv("HOME", str(tmp_path / "u"))
    assert (
        session.sessions_dir()
        == tmp_path / "u" / ".shadetree-ai-plugins" / "code-guard" / "state" / "sessions"
    )


@pytest.mark.parametrize(
    ("value", "expected"), [("~", "code-guard"), ("~/x", "x/code-guard"), ("~/x/", "x/code-guard")]
)
def test_home_env_expands_tilde_like_common(monkeypatch, tmp_path, value, expected):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", value)
    assert plugin_home.state_dir() == tmp_path / expected


def test_home_env_is_not_stripped(monkeypatch, tmp_path):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", f"{tmp_path}/sp ")
    assert plugin_home.state_dir() == Path(f"{tmp_path}/sp ") / "code-guard"


def test_data_dirs_and_config_path(home):
    assert plugin_home.data_dir("state") == home / "state" and (home / "state").is_dir()
    assert plugin_home.config_path() == home / "config.json"
    assert (home.stat().st_mode & 0o777) == 0o700
    with pytest.raises(ValueError):
        plugin_home.data_dir("other")


def test_legacy_sessions_dir_moved_once(home):
    old = home / "sessions"
    old.mkdir(parents=True)
    (old / "s1.json").write_text(json.dumps({"files": ["/a.py"], "updated": 0}))
    plugin_home.migrate_legacy_layout()
    assert not old.exists() and (home / "state" / "sessions" / "s1.json").is_file()
    old.mkdir()
    plugin_home.migrate_legacy_layout()  # target exists: never merged or overwritten
    assert old.is_dir()


def test_write_json_atomic_sorted_and_leaves_no_temp(tmp_path):
    target = tmp_path / "d" / "x.json"
    plugin_home.write_json_atomic(target, {"b": 1, "a": {"c": 2}})
    assert target.read_text() == '{\n  "a": {\n    "c": 2\n  },\n  "b": 1\n}\n'
    assert [p.name for p in target.parent.iterdir()] == ["x.json"]


def test_write_text_atomic_failure_keeps_old_and_removes_temp(tmp_path, monkeypatch):
    target = tmp_path / "x.txt"
    target.write_text("old")

    def boom(*_):
        raise OSError("disk full")

    monkeypatch.setattr(plugin_home.os, "replace", boom)
    with pytest.raises(OSError):
        plugin_home.write_text_atomic(target, "new")
    assert target.read_text() == "old" and [p.name for p in tmp_path.iterdir()] == ["x.txt"]


def test_legacy_toml_conversion_leaves_no_temp(project):
    claude = project / ".claude"
    (claude / "code-guard.toml").write_text('level = "info"\n')
    load_config(project)
    assert sorted(p.name for p in claude.iterdir()) == [
        "code-guard.json",
        "code-guard.toml.migrated",
    ]


def test_log_line_appends_and_caps_size(home):
    log = home / "logs" / "code-guard.log"
    log.parent.mkdir(parents=True)
    log.write_text("old line\n" * 40_000)  # ~360 KB, over the cap
    plugin_home.log_line("post-edit: skipped (boom)\nsecond")
    text = log.read_text()
    assert len(text.encode()) <= plugin_home.LOG_MAX_BYTES
    assert text.splitlines()[-1].endswith("post-edit: skipped (boom) second")
    assert text.startswith("old line\n")  # cut at a whole line
