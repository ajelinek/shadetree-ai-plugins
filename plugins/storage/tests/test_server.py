"""In-memory tests for the storage broker: the tool surface through fastmcp.Client, and the
store's path, revision, locking and read-only SQL rules directly."""

from __future__ import annotations

import json
import os
import sqlite3
import stat
import subprocess
import sys

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError
from shadetree_ai_plugins_storage import server as srv
from shadetree_ai_plugins_storage import store


async def call(name: str, **args):
    async with Client(srv.mcp) as client:
        return (await client.call_tool(name, args)).data


# ------------------------------------------------------------------ documents


async def test_missing_document_reads_as_absent(plugins_home):
    r = await call("storage_get", plugin="zero-inbox", path="config.json")
    assert r == {"path": "config.json", "exists": False, "rev": None, "data": None}
    assert not (plugins_home / "zero-inbox").exists()


async def test_put_then_get_round_trips_with_rev(plugins_home):
    w = await call("storage_put", plugin="demo", path="state/profile.json", data={"b": 1, "a": 2})
    assert w["written"] is True
    r = await call("storage_get", plugin="demo", path="state/profile.json")
    assert r["data"] == {"a": 2, "b": 1}
    assert r["rev"] == w["rev"]
    on_disk = (plugins_home / "demo" / "state" / "profile.json").read_text()
    assert on_disk == '{\n  "a": 2,\n  "b": 1\n}\n'


async def test_home_is_private(plugins_home):
    await call("storage_put", plugin="demo", path="config.json", data={})
    assert stat.S_IMODE((plugins_home / "demo").stat().st_mode) == 0o700


async def test_stale_rev_is_a_conflict_with_current_data():
    first = await call("storage_put", plugin="demo", path="config.json", data={"v": 1})
    await call("storage_put", plugin="demo", path="config.json", data={"v": 2})
    r = await call(
        "storage_put", plugin="demo", path="config.json", data={"v": 3}, if_rev=first["rev"]
    )
    assert r["written"] is False and r["conflict"] is True
    assert r["data"] == {"v": 2}
    ok = await call(
        "storage_put", plugin="demo", path="config.json", data={"v": 3}, if_rev=r["rev"]
    )
    assert ok["written"] is True


async def test_absent_creates_once():
    a = await call(
        "storage_put", plugin="demo", path="state/lock.json", data={"t": "x"}, if_rev="absent"
    )
    b = await call(
        "storage_put", plugin="demo", path="state/lock.json", data={"t": "y"}, if_rev="absent"
    )
    assert a["written"] is True
    assert b["conflict"] is True and b["data"] == {"t": "x"}


async def test_patch_merges_top_level_and_null_removes():
    await call(
        "storage_put", plugin="demo", path="config.json", data={"a": 1, "b": {"x": 1}, "c": 3}
    )
    r = await call(
        "storage_patch", plugin="demo", path="config.json", changes={"b": {"y": 2}, "c": None}
    )
    assert r["data"] == {"a": 1, "b": {"y": 2}}


async def test_patch_creates_missing_object():
    r = await call("storage_patch", plugin="demo", path="config.json", changes={"on": True})
    assert r["written"] is True and r["data"] == {"on": True}


async def test_patch_refuses_a_non_object():
    await call("storage_put", plugin="demo", path="state/list.json", data=[1, 2])
    with pytest.raises(ToolError, match="not an object"):
        await call("storage_patch", plugin="demo", path="state/list.json", changes={"a": 1})


async def test_invalid_json_is_an_error_and_left_alone(plugins_home):
    f = plugins_home / "demo" / "config.json"
    f.parent.mkdir(parents=True)
    f.write_text("{oops")
    with pytest.raises(ToolError, match="not valid JSON"):
        await call("storage_get", plugin="demo", path="config.json")
    with pytest.raises(ToolError, match="not valid JSON"):
        await call("storage_patch", plugin="demo", path="config.json", changes={"a": 1})
    assert f.read_text() == "{oops"
    d = await call("storage_delete", plugin="demo", path="config.json")
    assert d["deleted"] is True


async def test_delete_checks_rev_and_reports_missing():
    w = await call("storage_put", plugin="demo", path="state/x.json", data=1)
    assert (await call("storage_delete", plugin="demo", path="state/x.json", if_rev="0" * 16))[
        "conflict"
    ]
    assert (await call("storage_delete", plugin="demo", path="state/x.json", if_rev=w["rev"]))[
        "deleted"
    ]
    assert (await call("storage_delete", plugin="demo", path="state/x.json"))["deleted"] is False


async def test_oversize_document_is_refused():
    with pytest.raises(ToolError, match="over"):
        await call(
            "storage_put", plugin="demo", path="state/big.json", data="x" * store.MAX_DOC_BYTES
        )


# ------------------------------------------------------------------ jsonl


async def test_append_and_tail(plugins_home):
    for i in range(5):
        await call("storage_append", plugin="demo", path="state/seen.jsonl", record={"i": i})
    r = await call("storage_get", plugin="demo", path="state/seen.jsonl", tail=2)
    assert r["count"] == 5 and r["records"] == [{"i": 3}, {"i": 4}] and r["truncated"] is True
    lines = (plugins_home / "demo" / "state" / "seen.jsonl").read_text().splitlines()
    assert lines[0] == '{"i":0}'


async def test_append_repairs_a_missing_final_newline_and_reports_bad_lines(plugins_home):
    f = plugins_home / "demo" / "logs" / "events.jsonl"
    f.parent.mkdir(parents=True)
    f.write_text('{"a":1}\nnot json\n{"a":2}')
    await call("storage_append", plugin="demo", path="logs/events.jsonl", record={"a": 3})
    r = await call("storage_get", plugin="demo", path="logs/events.jsonl")
    assert r["records"] == [{"a": 1}, {"a": 2}, {"a": 3}]
    assert r["invalid_lines"] == [2]


async def test_tools_refuse_the_wrong_file_type():
    with pytest.raises(ToolError, match=".json files"):
        await call("storage_put", plugin="demo", path="state/seen.jsonl", data={})
    with pytest.raises(ToolError, match=".jsonl files"):
        await call("storage_append", plugin="demo", path="state/a.json", record={})


def _run_workers(root, code: str, n: int) -> list[str]:
    """Run `code` in `n` separate Python processes against `root`; return each one's stdout."""
    env = {**os.environ, "SHADETREE_AI_PLUGINS_HOME": str(root)}
    procs = [
        subprocess.Popen(
            [sys.executable, "-c", code, str(w)], env=env, stdout=subprocess.PIPE, text=True
        )
        for w in range(n)
    ]
    outs = [p.communicate(timeout=60)[0].strip() for p in procs]
    assert all(p.returncode == 0 for p in procs)
    return outs


def test_concurrent_appends_from_processes_lose_nothing(plugins_home):
    code = (
        "import sys\nfrom shadetree_ai_plugins_storage import store\n"
        "for i in range(50): store.append('demo', 'state/log.jsonl', {'w': sys.argv[1], 'i': i})"
    )
    _run_workers(plugins_home, code, 4)
    lines = (plugins_home / "demo" / "state" / "log.jsonl").read_text().splitlines()
    assert len(lines) == 200
    assert all(json.loads(line) for line in lines)


def test_absent_lets_exactly_one_process_win(plugins_home):
    code = (
        "import sys\nfrom shadetree_ai_plugins_storage import store\n"
        "print(store.put('demo', 'state/lock.json', {'w': sys.argv[1]}, store.ABSENT)['written'])"
    )
    assert sorted(_run_workers(plugins_home, code, 6)) == ["False"] * 5 + ["True"]


# ------------------------------------------------------------------ names and paths


@pytest.mark.parametrize("plugin", ["Zero", "../x", "a_b", "", "-a", "a" * 65])
def test_bad_plugin_names(plugin):
    with pytest.raises(store.StorageError):
        store.doc_path(plugin, "config.json")


@pytest.mark.parametrize(
    "path",
    [
        "/etc/passwd",
        "../x.json",
        "state/../config.json",
        "state/.hidden.json",
        "state/x.txt",
        "notes.json",
        "db/users.json",
        "state",
        "state//x.json",
        "a/b/c/d/e/f/g/h/i.json",
    ],
)
def test_bad_document_paths(path):
    with pytest.raises(store.StorageError):
        store.doc_path("demo", path)


def test_symlink_out_of_the_home_is_refused(plugins_home, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (plugins_home / "demo").mkdir(parents=True)
    (plugins_home / "demo" / "state").symlink_to(outside)
    with pytest.raises(store.StorageError, match="outside"):
        store.doc_path("demo", "state/x.json")


# ------------------------------------------------------------------ list


async def test_list_shows_documents_and_databases_but_not_internals(plugins_home):
    await call("storage_put", plugin="demo", path="config.json", data={})
    await call("storage_append", plugin="demo", path="state/a.jsonl", record=1)
    db = plugins_home / "demo" / "db" / "users.sqlite3"
    db.parent.mkdir()
    sqlite3.connect(db).close()
    (db.parent / "users.sqlite3-wal").write_text("")
    r = await call("storage_list", plugin="demo")
    kinds = {f["path"]: f["kind"] for f in r["files"]}
    assert kinds == {"config.json": "json", "state/a.jsonl": "jsonl", "db/users.sqlite3": "db"}
    only_db = await call("storage_list", plugin="demo", prefix="db/")
    assert [f["path"] for f in only_db["files"]] == ["db/users.sqlite3"]


async def test_list_of_an_unknown_plugin_is_empty():
    r = await call("storage_list", plugin="nobody")
    assert r["exists"] is False and r["files"] == []


# ------------------------------------------------------------------ query


@pytest.fixture
def users_db(plugins_home):
    path = plugins_home / "demo" / "db" / "users.sqlite3"
    path.parent.mkdir(parents=True)
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("CREATE TABLE users (uid TEXT PRIMARY KEY, email TEXT, avatar BLOB)")
    conn.executemany(
        "INSERT INTO users VALUES (?, ?, ?)",
        [(f"u{i}", f"u{i}@x.test", b"\x00\x01") for i in range(10)],
    )
    conn.commit()
    yield path, conn
    conn.close()


async def test_query_reads_rows_with_params_and_limit(users_db):
    r = await call(
        "storage_query",
        plugin="demo",
        db="users.sqlite3",
        sql="SELECT uid, email, avatar FROM users WHERE uid != ? ORDER BY uid",
        params=["u0"],
        limit=3,
    )
    assert r["columns"] == ["uid", "email", "avatar"]
    assert r["rows"][0] == ["u1", "u1@x.test", "<blob 2 bytes>"]
    assert r["row_count"] == 3 and r["truncated"] is True


async def test_query_discovers_schema(users_db):
    r = await call(
        "storage_query", plugin="demo", db="users.sqlite3", sql="SELECT name FROM sqlite_master"
    )
    assert ["users"] in r["rows"]
    r = await call(
        "storage_query", plugin="demo", db="users.sqlite3", sql="PRAGMA table_info(users)"
    )
    assert [row[1] for row in r["rows"]] == ["uid", "email", "avatar"]


async def test_query_sees_a_live_writers_committed_rows(users_db):
    _, conn = users_db
    conn.execute("INSERT INTO users VALUES ('new', 'n@x.test', NULL)")
    conn.commit()
    r = await call(
        "storage_query", plugin="demo", db="users.sqlite3", sql="SELECT count(*) FROM users"
    )
    assert r["rows"] == [[11]]


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM users",
        "UPDATE users SET email = 'x'",
        "INSERT INTO users VALUES ('z', 'z', NULL)",
        "DROP TABLE users",
        "CREATE TABLE t (a)",
        "ATTACH DATABASE '/tmp/other.db' AS o",
        "PRAGMA user_version = 7",
        "PRAGMA journal_mode = DELETE",
        "SELECT 1; DELETE FROM users",
        "VACUUM",
    ],
)
async def test_query_refuses_anything_but_reads(users_db, sql):
    with pytest.raises(ToolError):
        await call("storage_query", plugin="demo", db="users.sqlite3", sql=sql)
    _, conn = users_db
    assert conn.execute("SELECT count(*) FROM users").fetchone() == (10,)
    assert conn.execute("PRAGMA user_version").fetchone() == (0,)


async def test_query_stops_a_runaway_statement(users_db, monkeypatch):
    monkeypatch.setattr(store, "QUERY_SECONDS", 0.2)
    sql = "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT count(*) FROM n"
    with pytest.raises(ToolError, match="time limit"):
        await call("storage_query", plugin="demo", db="users.sqlite3", sql=sql)


async def test_query_needs_an_existing_db_file():
    with pytest.raises(ToolError, match="no database"):
        await call("storage_query", plugin="demo", db="users.sqlite3", sql="SELECT 1")
    with pytest.raises(ToolError, match="ends in"):
        await call("storage_query", plugin="demo", db="users.json", sql="SELECT 1")
