import json
import os

import pytest
from fastmcp import Client
from fua_helpers import raw
from shadetree_ai_plugins_firebase_user_analytics import firebase, google_auth, http, registry
from shadetree_ai_plugins_firebase_user_analytics.server import mcp

USERS = [firebase.normalize_user(u) for u in (
    raw("a", "a@acme.com", login="1763600000000"),
    raw("b", "b@gmail.com", ["google.com"], login="1763000000000"),
)]


@pytest.fixture
def fetch(monkeypatch):
    calls = []

    def fake(project_id):
        calls.append(project_id)
        return USERS, False

    monkeypatch.setattr(firebase, "fetch_users", fake)
    return calls


async def call(name, args=None):
    async with Client(mcp) as client:
        return (await client.call_tool(name, args or {})).data


async def test_tools_never_take_or_return_secrets():
    async with Client(mcp) as client:
        for tool in await client.list_tools():
            schema = json.dumps(tool.input_schema).lower()
            assert "token" not in schema.replace("nexttoken", "")
            assert "password" not in schema and "api_key" not in schema


async def test_check_setup_reports_missing_adc_without_network():
    out = await call("check_setup")  # HOME is a temp dir, so no gcloud ADC file exists
    assert out["adc"]["found"] is False and "application-default login" in out["next"]


async def test_aggregate_before_refresh_says_to_refresh():
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    out = await call("users_by_domain", {"project": "acme"})
    assert out["ok"] is False and out["error"] == "config" and "refresh_users" in out["detail"]


async def test_unregistered_project_is_a_structured_error():
    out = await call("users_by_domain", {"project": "ghost"})
    assert out["ok"] is False and out["error"] == "config"


async def test_refresh_then_aggregate_with_cache_age(fetch):
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    refreshed = await call("refresh_users", {})
    assert refreshed["users"] == 2 and fetch == ["acme-prod"]
    out = await call("users_by_domain", {})
    assert out["ok"] and out["matched"] == 2 and out["cache"]["userCount"] == 2
    assert "fetchedAt" in out["cache"] and out["cache"]["stale"] is False
    assert fetch == ["acme-prod"]  # the aggregate did not refetch
    await call("users_by_provider", {"refresh": True})
    assert fetch == ["acme-prod", "acme-prod"]


async def test_bad_filter_is_a_structured_error(fetch):
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    out = await call("users_by_domain", {"filters": {"bogus": 1}})
    assert out["ok"] is False and out["error"] == "filters"


async def test_export_returns_path_not_rows(fetch):
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    out = await call("export_csv", {"refresh": True, "filters": {"domain": "acme.com"}})
    assert out["ok"] and out["rows"] == 1 and os.path.exists(out["path"])
    assert "a@acme.com" not in json.dumps({k: v for k, v in out.items() if k != "path"})


async def test_history_and_remove(fetch):
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    await call("refresh_users", {})
    assert len((await call("history", {}))["snapshots"]) == 1
    await call("remove_project", {"alias": "acme"})
    assert (await call("list_projects"))["projects"] == []


async def test_api_failure_includes_grant_hint(monkeypatch):
    def deny(project_id):
        raise http.HttpError("HTTP 403: caller does not have permission", 403)

    monkeypatch.setattr(firebase, "fetch_users", deny)
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    out = await call("refresh_users", {})
    assert out["error"] == "api" and "Firebase Authentication Viewer" in out["fix"]


async def test_missing_adc_is_setup_required(monkeypatch):
    def nope(project_id):
        raise google_auth.GoogleAuthError("setup_required: no gcloud credentials")

    monkeypatch.setattr(firebase, "fetch_users", nope)
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    out = await call("refresh_users", {})
    assert out["error"] == "setup_required" and "setup_command" in out


def test_registry_resolution():
    registry.upsert("one", "one-project-1")
    assert registry.resolve(None) == ("one", "one-project-1")
    registry.upsert("two", "two-project-2", make_default=True)
    assert registry.resolve("one-project-1") == ("one", "one-project-1")
    assert registry.resolve(None)[0] == "two"
    for bad in (("BAD ALIAS", "xyz-project-1"), ("ok", "Bad_ID")):
        with pytest.raises(registry.ConfigError):
            registry.upsert(*bad)


def test_adc_info_never_exposes_secrets(tmp_path, monkeypatch):
    adc = tmp_path / "adc.json"
    adc.write_text(json.dumps({"type": "authorized_user", "client_id": "cid",
                               "client_secret": "SECRET", "refresh_token": "REFRESH",
                               "quota_project_id": "qp"}))
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", str(adc))
    info = google_auth.adc_info()
    assert info["type"] == "authorized_user" and info["quotaProjectId"] == "qp"
    assert "SECRET" not in json.dumps(info) and "REFRESH" not in json.dumps(info)
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", str(tmp_path / "missing.json"))
    assert google_auth.adc_info()["found"] is False


def test_config_written_atomically_to_plugin_home(home):
    registry.upsert("one", "one-project-1")
    path = home / "config.json"
    assert registry.config_path() == path
    assert json.loads(path.read_text())["projects"] == {"one": {"projectId": "one-project-1"}}
    assert path.read_text().endswith("\n")
    assert [p.name for p in home.iterdir() if p.name.startswith(".") or p.suffix == ".tmp"] == []


async def test_check_setup_reports_home_and_config_status(home):
    out = await call("check_setup")
    assert out["home"] == str(home) and "configPath" not in out
    assert out["config"] == {"path": str(home / "config.json"), "exists": False, "valid": True}
    await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
    assert (await call("check_setup"))["config"]["exists"] is True


async def test_invalid_config_is_reported_and_never_overwritten(home):
    home.mkdir(parents=True)
    (home / "config.json").write_text("{not json")
    out = await call("check_setup")
    assert out["ok"] is False and out["config"]["valid"] is False and out["home"] == str(home)
    for bad in ("[1, 2]", "{not json"):
        (home / "config.json").write_text(bad)
        out = await call("configure_project", {"alias": "acme", "project_id": "acme-prod"})
        assert out["ok"] is False and str(home / "config.json") in out["detail"]
        assert (home / "config.json").read_text() == bad
