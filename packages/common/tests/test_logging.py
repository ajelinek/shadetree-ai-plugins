from shadetree_ai_plugins_common.logging import get_logger


def test_logger_writes_to_stderr_not_stdout(capsys):
    logger = get_logger("test-logger", to_file=False)
    logger.info("hello")
    captured = capsys.readouterr()
    assert "hello" in captured.err
    assert captured.out == ""


def test_file_log_goes_to_plugin_logs_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path))
    logger = get_logger("test-file-logger")
    logger.info("hello")
    for handler in logger.handlers:
        handler.flush()
    assert "hello" in (tmp_path / "test-file-logger" / "logs" / "test-file-logger.log").read_text()


def test_file_log_uses_plugin_home_when_given(tmp_path, monkeypatch):
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(tmp_path))
    logger = get_logger("shadetree-ai-plugins-demo", home="demo")
    logger.info("hello")
    for handler in logger.handlers:
        handler.flush()
    assert "hello" in (tmp_path / "demo" / "logs" / "shadetree-ai-plugins-demo.log").read_text()
    assert not (tmp_path / "shadetree-ai-plugins-demo").exists()
