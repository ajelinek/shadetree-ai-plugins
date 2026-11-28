"""Where the plugin keeps its files, and the one-time move from the old layout."""

from __future__ import annotations

import os
import subprocess
import sys

from shadetree_ai_plugins_audiobook_creator import home, setup_check


def test_importing_the_server_never_migrates(tmp_path):
    """Only __main__ runs the legacy move, so an import (tests, fastmcp dev) can't
    touch the developer's real ~/.cache/audiobook-creator/models."""
    legacy = tmp_path / "home" / ".cache" / "audiobook-creator" / "models"
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"real model")
    env = {
        **os.environ,
        "HOME": str(tmp_path / "home"),
        "SHADETREE_AI_PLUGINS_HOME": str(tmp_path / "plugins-home"),
    }
    subprocess.run(
        [sys.executable, "-c", "import shadetree_ai_plugins_audiobook_creator.server"],
        env=env,
        check=True,
    )
    assert (legacy / "kokoro-v1.0.int8.onnx").read_bytes() == b"real model"
    assert not (tmp_path / "plugins-home" / "audiobook-creator" / "cache" / "models").exists()


def test_migration_leaves_a_models_dir_outside_home_untouched(plugins_home, tmp_path_factory):
    real_looking = tmp_path_factory.mktemp("real-home") / ".cache" / "audiobook-creator" / "models"
    real_looking.mkdir(parents=True)
    (real_looking / "sentinel.onnx").write_bytes(b"keep")

    home.migrate_legacy_layout()

    assert (real_looking / "sentinel.onnx").read_bytes() == b"keep"
    assert not (setup_check.model_dir() / "sentinel.onnx").exists()


def test_models_live_in_the_plugin_home_cache(plugins_home):
    assert setup_check.model_dir() == (
        plugins_home / "plugins-home" / "audiobook-creator" / "cache" / "models"
    )
    assert setup_check.model_file().parent == setup_check.model_dir()
    assert setup_check.voices_file().parent == setup_check.model_dir()


def test_resolving_the_model_dir_does_not_migrate(plugins_home):
    legacy = plugins_home / ".cache" / "audiobook-creator" / "models"
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"model")

    setup_check.model_dir()

    assert (legacy / "kokoro-v1.0.int8.onnx").exists()


def test_legacy_cache_is_moved_once_and_never_overwritten(plugins_home):
    legacy = plugins_home / ".cache" / "audiobook-creator" / "models"
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"model")
    (legacy / "voices-v1.0.bin").write_bytes(b"voices")

    moved = home.migrate_legacy_layout()

    target = setup_check.model_dir()
    assert moved
    assert (target / "kokoro-v1.0.int8.onnx").read_bytes() == b"model"
    assert setup_check.models_present()
    assert not legacy.exists()

    # A second run is a no-op, and a reappearing legacy dir is left alone.
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"stale")
    home.migrate_legacy_layout()
    assert (target / "kokoro-v1.0.int8.onnx").read_bytes() == b"model"
    assert (legacy / "kokoro-v1.0.int8.onnx").read_bytes() == b"stale"


def test_legacy_log_dir_is_folded_into_the_plugin_home(plugins_home):
    root = plugins_home / "plugins-home"
    old_dir = root / home.LOGGER_NAME
    old_dir.mkdir(parents=True)
    (old_dir / f"{home.LOGGER_NAME}.log").write_text("old\n")

    home.migrate_legacy_layout()
    home.migrate_legacy_layout()

    new_log = root / "audiobook-creator" / "logs" / f"{home.LOGGER_NAME}.log"
    assert new_log.read_text() == "old\n"
    assert not old_dir.exists()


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
