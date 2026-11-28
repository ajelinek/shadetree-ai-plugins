import io
import json

from shadetree_ai_plugins_code_guard.runner import main


def run(args, monkeypatch, cwd):
    monkeypatch.chdir(cwd)
    out = io.StringIO()
    code = main(args, io.StringIO(""), out, io.StringIO())
    return code, out.getvalue()


def test_doctor_reports_home_layers_and_level(project, home, monkeypatch):
    home.mkdir(parents=True)
    (home / "config.json").write_text('{"level": "info"}')
    (project / ".claude" / "code-guard.local.json").write_text("{not json")
    code, text = run(["doctor"], monkeypatch, project)
    assert code == 1
    assert f"home: {home}" in text
    assert f"user     ok       {home / 'config.json'}" in text
    assert "project  missing  " in text and "local    invalid  " in text
    assert "CODE_GUARD_LEVEL: not set" in text and "level: info" in text


def test_doctor_shows_env_override(project, monkeypatch):
    monkeypatch.setenv("CODE_GUARD_LEVEL", "strict")
    code, text = run(["doctor"], monkeypatch, project)
    assert code == 0
    assert "CODE_GUARD_LEVEL: strict (overrides every file)" in text and "level: strict" in text


def test_set_changes_only_the_key_in_project_layer(project, monkeypatch):
    path = project / ".claude" / "code-guard.json"
    path.write_text(json.dumps({"level": "info", "checks": {"complexity": {"ccn": {"warn": 5}}}}))
    code, text = run(["set", "project", "checks.complexity.ccn.error", "20"], monkeypatch, project)
    assert code == 0 and "checks.complexity.ccn.error" in text and str(path) in text
    assert json.loads(path.read_text()) == {
        "level": "info",
        "checks": {"complexity": {"ccn": {"warn": 5, "error": 20}}},
    }
    assert path.read_text().startswith('{\n  "checks"')  # sorted, 2-space


def test_set_user_layer_honors_home_env(project, home, monkeypatch):
    code, _ = run(["set", "user", "level", '"strict"'], monkeypatch, project)
    assert code == 0 and json.loads((home / "config.json").read_text()) == {"level": "strict"}


def test_set_local_layer_and_list_value(project, monkeypatch):
    code, _ = run(["set", "local", "scope.exclude", '["**/gen/**"]'], monkeypatch, project)
    path = project / ".claude" / "code-guard.local.json"
    assert code == 0 and json.loads(path.read_text()) == {"scope": {"exclude": ["**/gen/**"]}}


def test_set_refuses_invalid_value_unknown_key_bad_level_and_bad_layer(project, monkeypatch):
    path = project / ".claude" / "code-guard.json"
    for args in (
        ["set", "project", "level", "strict"],  # not JSON
        ["set", "project", "checks.complexity.bogus", "1"],
        ["set", "project", "level", '"loud"'],
        ["set", "team", "level", '"off"'],
        ["set", "project", "level"],
    ):
        code, text = run(args, monkeypatch, project)
        assert code != 0 and "nothing written" in text, args
    assert not path.exists()


def test_set_refuses_to_overwrite_invalid_file(project, monkeypatch):
    path = project / ".claude" / "code-guard.json"
    path.write_text("{not json")
    code, text = run(["set", "project", "level", '"off"'], monkeypatch, project)
    assert code == 1 and "invalid" in text and path.read_text() == "{not json"


def test_set_converts_legacy_toml_first(project, monkeypatch):
    claude = project / ".claude"
    (claude / "code-guard.toml").write_text('level = "info"\n')
    code, _ = run(["set", "project", "report.max_findings", "3"], monkeypatch, project)
    assert code == 0
    assert json.loads((claude / "code-guard.json").read_text()) == {
        "level": "info",
        "report": {"max_findings": 3},
    }
