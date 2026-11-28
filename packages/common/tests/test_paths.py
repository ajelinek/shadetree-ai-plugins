import stat

import pytest
from shadetree_ai_plugins_common.paths import config_path, data_dir, plugin_home, state_dir


@pytest.fixture
def no_home_env(monkeypatch, tmp_path):
    for var in ("SHADETREE_AI_PLUGINS_HOME", "CLAUDE_PLUGIN_DATA", "CLAUDE_CONFIG_DIR"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    return tmp_path


DEFAULT = (".claude", "plugins", "data", "demo-shadetree-ai-plugins")


@pytest.fixture
def home(monkeypatch, tmp_path):
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    return root


def test_state_dir_created(no_home_env):
    d = state_dir("demo")
    assert d.exists()
    assert d == no_home_env.joinpath(*DEFAULT)


def test_plugin_home_defaults_to_claude_plugin_data_and_does_not_create(no_home_env):
    d = plugin_home("demo")
    assert d == no_home_env.joinpath(*DEFAULT)
    assert not d.exists()


def test_claude_plugin_data_is_the_home(no_home_env, monkeypatch):
    monkeypatch.setenv("CLAUDE_PLUGIN_DATA", str(no_home_env / "pd"))
    assert state_dir("demo") == no_home_env / "pd"


def test_claude_config_dir_moves_the_default(no_home_env, monkeypatch):
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", "~/cfg")
    expected = no_home_env / "cfg" / "plugins" / "data" / "demo-shadetree-ai-plugins"
    assert plugin_home("demo") == expected


def test_empty_env_vars_fall_back_to_default(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "")
    monkeypatch.setenv("CLAUDE_PLUGIN_DATA", "")
    assert plugin_home("demo") == no_home_env.joinpath(*DEFAULT)


def test_override_wins_over_claude_plugin_data(home, monkeypatch):
    monkeypatch.setenv("CLAUDE_PLUGIN_DATA", "/nowhere")
    assert state_dir("demo") == home / "demo"


def test_override_expands_user(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "~/elsewhere")
    assert plugin_home("demo") == no_home_env / "elsewhere" / "demo"


def test_state_dir_is_private(home):
    d = state_dir("demo")
    assert stat.S_IMODE(d.stat().st_mode) == 0o700


@pytest.mark.parametrize("kind", ["state", "cache", "logs"])
def test_data_dir_created_under_plugin_home(home, kind):
    d = data_dir("demo", kind)
    assert d == home / "demo" / kind
    assert d.is_dir()


def test_data_dir_rejects_unknown_kind(home):
    with pytest.raises(ValueError):
        data_dir("demo", "tmp")


def test_config_path_is_config_json_in_plugin_home(home):
    assert config_path("demo") == home / "demo" / "config.json"
