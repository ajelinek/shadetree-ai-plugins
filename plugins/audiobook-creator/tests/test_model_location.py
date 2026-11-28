"""Where the Kokoro weights live, and the one-time move from the old cache."""

from __future__ import annotations

from shadetree_ai_plugins_audiobook_creator import setup_check


def test_models_live_in_the_plugin_home_cache(isolated_home):
    assert setup_check.model_dir() == (
        isolated_home / "plugins-home" / "audiobook-creator" / "cache" / "models"
    )
    assert setup_check.model_file().parent == setup_check.model_dir()
    assert setup_check.voices_file().parent == setup_check.model_dir()


def test_legacy_cache_is_moved_once_and_never_overwritten(isolated_home):
    legacy = isolated_home / ".cache" / "audiobook-creator" / "models"
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"model")
    (legacy / "voices-v1.0.bin").write_bytes(b"voices")

    target = setup_check.model_dir()

    assert (target / "kokoro-v1.0.int8.onnx").read_bytes() == b"model"
    assert setup_check.models_present()
    assert not legacy.exists()

    # A second resolution is a no-op, and a reappearing legacy dir is left alone.
    legacy.mkdir(parents=True)
    (legacy / "kokoro-v1.0.int8.onnx").write_bytes(b"stale")
    assert setup_check.model_dir() == target
    assert (target / "kokoro-v1.0.int8.onnx").read_bytes() == b"model"
    assert (legacy / "kokoro-v1.0.int8.onnx").read_bytes() == b"stale"


def test_setup_report_points_at_the_new_cache(isolated_home):
    report = setup_check.setup_report(download=False, log=lambda _: None)
    assert report["model"]["cache_dir"] == str(setup_check.model_dir())


def test_legacy_log_dir_is_folded_into_the_plugin_home(isolated_home):
    from shadetree_ai_plugins_audiobook_creator import server

    root = isolated_home / "plugins-home"
    old_dir = root / server.LOGGER_NAME
    old_dir.mkdir(parents=True)
    (old_dir / f"{server.LOGGER_NAME}.log").write_text("old\n")

    server.migrate_legacy_log()
    server.migrate_legacy_log()

    new_log = root / "audiobook-creator" / "logs" / f"{server.LOGGER_NAME}.log"
    assert new_log.read_text() == "old\n"
    assert not old_dir.exists()
