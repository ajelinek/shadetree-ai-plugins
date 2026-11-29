import stat

import pytest
from shadetree_ai_plugins_common.paths import (
    config_path,
    data_dir,
    plugin_home,
    plugins_root,
    state_dir,
)


@pytest.fixture
def no_home_env(monkeypatch, tmp_path):
    monkeypatch.delenv("SHADETREE_AI_PLUGINS_HOME", raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    return tmp_path


@pytest.fixture
def home(monkeypatch, tmp_path):
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    return root


def test_default_root_is_dot_shadetree_ai_plugins(no_home_env):
    assert plugins_root() == no_home_env / ".shadetree-ai-plugins"


def test_plugin_home_is_named_folder_and_not_created(no_home_env):
    d = plugin_home("demo")
    assert d == no_home_env / ".shadetree-ai-plugins" / "demo"
    assert not d.exists()


def test_state_dir_created(no_home_env):
    d = state_dir("demo")
    assert d.is_dir()
    assert d == no_home_env / ".shadetree-ai-plugins" / "demo"


def test_claude_plugin_data_is_ignored(no_home_env, monkeypatch):
    monkeypatch.setenv("CLAUDE_PLUGIN_DATA", str(no_home_env / "pd"))
    assert plugin_home("demo") == no_home_env / ".shadetree-ai-plugins" / "demo"


def test_empty_override_falls_back_to_default(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "")
    assert plugin_home("demo") == no_home_env / ".shadetree-ai-plugins" / "demo"


def test_override_replaces_root(home):
    assert state_dir("demo") == home / "demo"


def test_override_expands_user(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "~/elsewhere")
    assert plugin_home("demo") == no_home_env / "elsewhere" / "demo"


def test_root_and_home_are_private(home):
    d = state_dir("demo")
    assert stat.S_IMODE(d.stat().st_mode) == 0o700
    assert stat.S_IMODE(home.stat().st_mode) == 0o700


def test_existing_root_keeps_its_mode(home):
    home.mkdir(mode=0o755)
    home.chmod(0o755)
    state_dir("demo")
    assert stat.S_IMODE(home.stat().st_mode) == 0o755


@pytest.mark.parametrize("kind", ["state", "cache", "logs", "db"])
def test_data_dir_created_under_plugin_home(home, kind):
    d = data_dir("demo", kind)
    assert d == home / "demo" / kind
    assert d.is_dir()


def test_data_dir_rejects_unknown_kind(home):
    with pytest.raises(ValueError):
        data_dir("demo", "tmp")


def test_config_path_is_config_json_in_plugin_home(home):
    assert config_path("demo") == home / "demo" / "config.json"
