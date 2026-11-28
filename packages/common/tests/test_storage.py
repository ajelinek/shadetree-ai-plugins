import json
import sqlite3

import pytest
from shadetree_ai_plugins_common import storage
from shadetree_ai_plugins_common.paths import config_path
from shadetree_ai_plugins_common.storage import (
    ConfigError,
    connect_sqlite,
    home_status,
    load_config,
    load_project_config,
    migrate_legacy,
    read_json,
    save_config,
    update_config,
    write_json_atomic,
    write_text_atomic,
)


@pytest.fixture(autouse=True)
def home(monkeypatch, tmp_path):
    root = tmp_path / "plugins-home"
    monkeypatch.setenv("SHADETREE_AI_PLUGINS_HOME", str(root))
    return root


def test_read_json_missing_returns_default(tmp_path):
    assert read_json(tmp_path / "nope.json", {"a": 1}) == {"a": 1}


def test_read_json_corrupt_returns_default_and_keeps_file(tmp_path):
    p = tmp_path / "bad.json"
    p.write_text("{not json")
    assert read_json(p, []) == []
    assert p.read_text() == "{not json"


def test_write_json_atomic_round_trips_and_leaves_no_temp(tmp_path):
    p = tmp_path / "sub" / "data.json"
    write_json_atomic(p, {"b": 2, "a": 1})
    assert json.loads(p.read_text()) == {"a": 1, "b": 2}
    assert p.read_text().endswith("\n")
    assert p.read_text().index('"a"') < p.read_text().index('"b"')
    assert [x.name for x in p.parent.iterdir()] == ["data.json"]


def test_write_json_atomic_failure_removes_temp_and_keeps_old(tmp_path):
    p = tmp_path / "data.json"
    write_json_atomic(p, {"ok": True})
    with pytest.raises(TypeError):
        write_json_atomic(p, {"bad": object()})
    assert json.loads(p.read_text()) == {"ok": True}
    assert [x.name for x in tmp_path.iterdir()] == ["data.json"]


def test_write_json_atomic_replace_failure_removes_temp_and_keeps_old(tmp_path, monkeypatch):
    p = tmp_path / "data.json"
    write_json_atomic(p, {"ok": True})

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(storage.os, "replace", boom)
    with pytest.raises(OSError, match="disk full"):
        write_json_atomic(p, {"ok": False})
    assert json.loads(p.read_text()) == {"ok": True}
    assert [x.name for x in tmp_path.iterdir()] == ["data.json"]


def test_load_config_fills_defaults_without_writing(home):
    assert load_config("demo", {"a": 1}) == {"a": 1}
    assert not config_path("demo").exists()


def test_load_config_file_overrides_defaults(home):
    save_config("demo", {"a": 2, "extra": "x"})
    assert load_config("demo", {"a": 1, "b": 3}) == {"a": 2, "b": 3, "extra": "x"}


def test_load_config_non_dict_file_uses_defaults(home):
    write_json_atomic(config_path("demo"), [1, 2])
    assert load_config("demo", {"a": 1}) == {"a": 1}


def test_update_config_merges_and_persists(home):
    save_config("demo", {"a": 1, "b": 2})
    assert update_config("demo", b=3, c=4) == {"a": 1, "b": 3, "c": 4}
    assert json.loads(config_path("demo").read_text()) == {"a": 1, "b": 3, "c": 4}


@pytest.mark.parametrize("bad", ["{not json", "[1, 2]\n"])
def test_update_config_refuses_invalid_existing_file(home, bad):
    p = config_path("demo")
    p.write_text(bad)
    before = p.read_bytes()
    with pytest.raises(ConfigError, match="config.json"):
        update_config("demo", a=1)
    assert p.read_bytes() == before
    assert [x.name for x in p.parent.iterdir()] == ["config.json"]


def test_config_error_is_a_value_error():
    assert issubclass(ConfigError, ValueError)


def test_update_config_creates_missing_file(home):
    assert update_config("demo", a=1) == {"a": 1}
    assert json.loads(config_path("demo").read_text()) == {"a": 1}


def test_home_status_missing_config(home):
    status = home_status("demo")
    path = config_path("demo")
    assert status == {
        "home": str(path.parent),
        "config": {"path": str(path), "exists": False, "valid": True},
    }


def test_home_status_does_not_create_the_home(home):
    status = home_status("never-used")
    assert not (home / "never-used").exists()
    assert status["config"]["exists"] is False


def test_home_status_valid_config(home):
    save_config("demo", {"a": 1})
    assert home_status("demo")["config"] == {
        "path": str(config_path("demo")),
        "exists": True,
        "valid": True,
    }


@pytest.mark.parametrize("bad", ["{not json", "\"text\"\n"])
def test_home_status_invalid_config(home, bad):
    config_path("demo").write_text(bad)
    config = home_status("demo")["config"]
    assert config["exists"] is True and config["valid"] is False
    assert config_path("demo").read_text() == bad


def test_write_text_atomic_writes_content_and_leaves_no_temp(tmp_path):
    p = tmp_path / "sub" / "log.jsonl"
    write_text_atomic(p, '{"a": 1}\n')
    assert p.read_text() == '{"a": 1}\n'
    assert [x.name for x in p.parent.iterdir()] == ["log.jsonl"]


def test_write_text_atomic_failure_removes_temp_and_keeps_old(tmp_path, monkeypatch):
    p = tmp_path / "notes.md"
    write_text_atomic(p, "old\n")

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(storage.os, "replace", boom)
    with pytest.raises(OSError, match="disk full"):
        write_text_atomic(p, "new\n")
    assert p.read_text() == "old\n"
    assert [x.name for x in tmp_path.iterdir()] == ["notes.md"]


def test_load_project_config_local_overrides_shared(tmp_path):
    claude = tmp_path / "repo" / ".claude"
    claude.mkdir(parents=True)
    (claude / "demo.json").write_text(json.dumps({"a": 1, "b": 1}))
    (claude / "demo.local.json").write_text(json.dumps({"b": 2}))
    assert load_project_config("demo", tmp_path / "repo") == {"a": 1, "b": 2}


def test_load_project_config_missing_or_invalid_is_empty(tmp_path):
    claude = tmp_path / ".claude"
    claude.mkdir()
    (claude / "demo.json").write_text("nope")
    assert load_project_config("demo", tmp_path) == {}


def test_connect_sqlite_uses_wal_and_busy_timeout(tmp_path):
    conn = connect_sqlite(tmp_path / "db" / "x.sqlite3", timeout=2.5)
    try:
        assert conn.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
        assert conn.execute("PRAGMA busy_timeout").fetchone()[0] == 2500
    finally:
        conn.close()


def test_connect_sqlite_closes_connection_when_pragma_fails(tmp_path, monkeypatch):
    class FakeConn:
        closed = False

        def execute(self, _sql):
            raise sqlite3.OperationalError("database is locked")

        def close(self):
            self.closed = True

    fake = FakeConn()
    monkeypatch.setattr(storage.sqlite3, "connect", lambda *_a, **_k: fake)
    with pytest.raises(sqlite3.OperationalError, match="locked"):
        connect_sqlite(tmp_path / "x.sqlite3")
    assert fake.closed


def test_migrate_moves_file_and_is_idempotent(tmp_path):
    old = tmp_path / "old.json"
    old.write_text("{}")
    new = tmp_path / "home" / "state" / "old.json"
    lines = migrate_legacy([(old, new)])
    assert lines == [f"{old} -> {new}"]
    assert new.read_text() == "{}" and not old.exists()
    assert migrate_legacy([(old, new)]) == []


def test_migrate_never_overwrites_existing_target(tmp_path):
    old = tmp_path / "old.json"
    old.write_text("old")
    new = tmp_path / "new.json"
    new.write_text("new")
    assert migrate_legacy([(old, new)]) == []
    assert old.read_text() == "old" and new.read_text() == "new"


def test_migrate_moves_directories(tmp_path):
    old = tmp_path / "legacy"
    (old / "nested").mkdir(parents=True)
    (old / "nested" / "f.txt").write_text("x")
    new = tmp_path / "home" / "cache" / "models"
    migrate_legacy([(old, new)])
    assert (new / "nested" / "f.txt").read_text() == "x"
    assert not old.exists()


def test_migrate_failure_does_not_stop_the_rest(tmp_path, monkeypatch):
    a, b = tmp_path / "a", tmp_path / "b"
    a.write_text("a")
    b.write_text("b")
    real_move = storage.shutil.move

    def flaky(src, dst):
        if str(src) == str(a):
            raise OSError("boom")
        return real_move(src, dst)

    monkeypatch.setattr(storage.shutil, "move", flaky)
    lines = migrate_legacy([(a, tmp_path / "x" / "a"), (b, tmp_path / "x" / "b")])
    assert lines[0].startswith(f"failed: {a}: ") and "boom" in lines[0]
    assert lines[1] == f"{b} -> {tmp_path / 'x' / 'b'}"
    assert a.exists()
