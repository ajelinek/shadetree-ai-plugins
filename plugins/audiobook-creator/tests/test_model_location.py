"""Where the plugin keeps its files."""

from __future__ import annotations

from shadetree_ai_plugins_audiobook_creator import setup_check


def test_models_live_in_the_plugin_home_cache(plugins_home):
    assert setup_check.model_dir() == (
        plugins_home / "plugins-home" / "audiobook-creator" / "cache" / "models"
    )
    assert setup_check.model_file().parent == setup_check.model_dir()
    assert setup_check.voices_file().parent == setup_check.model_dir()


def test_setup_report_names_the_home_config_and_model_dir(plugins_home):
    report = setup_check.setup_report(download=False, log=lambda _: None)
    plugin_home = plugins_home / "plugins-home" / "audiobook-creator"
    assert report["home"] == str(plugin_home)
    assert report["config"] == {
        "path": str(plugin_home / "config.json"),
        "exists": False,
        "valid": True,
    }
    assert report["model"]["dir"] == str(setup_check.model_dir())


def test_setup_report_flags_an_invalid_config_without_rewriting_it(plugins_home):
    config = plugins_home / "plugins-home" / "audiobook-creator" / "config.json"
    config.parent.mkdir(parents=True)
    config.write_text("not json")

    report = setup_check.setup_report(download=False, log=lambda _: None)

    assert report["config"]["exists"] is True
    assert report["config"]["valid"] is False
    assert config.read_text() == "not json"
