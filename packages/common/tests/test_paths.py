import stat

import pytest
from shadetree_ai_plugins_common.paths import config_path, data_dir, home_root, state_dir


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


def test_state_dir_created(no_home_env):
    d = state_dir("demo")
    assert d.exists()
    assert d == no_home_env / ".shadetree-ai-plugins" / "demo"


def test_home_root_defaults_to_dot_dir_and_does_not_create(no_home_env):
    root = home_root()
    assert root == no_home_env / ".shadetree-ai-plugins"
    assert not root.exists()


def test_empty_env_var_falls_back_to_default(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "")
    assert home_root() == no_home_env / ".shadetree-ai-plugins"


def test_env_var_moves_root(home):
    assert home_root() == home
    assert state_dir("demo") == home / "demo"


def test_env_var_expands_user(no_home_env, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", "~/elsewhere")
    assert home_root() == no_home_env / "elsewhere"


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
