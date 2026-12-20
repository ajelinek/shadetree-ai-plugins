import io
import json
import subprocess
import sys
import time
from pathlib import Path

import pytest
from shadetree_ai_plugins_code_guard import outcomes, runner, session, toast
from shadetree_ai_plugins_code_guard.home import NoPluginData
from shadetree_ai_plugins_code_guard.runner import main, post_edit, stop


def commit_all(root: Path) -> None:
    subprocess.run(["git", "add", "-A"], cwd=root, check=True)
    subprocess.run(["git", "commit", "-qm", "x"], cwd=root, check=True)


BRANCHY = """\
function tangled(a, b, c) {
  if (a && b) {
    for (let i = 0; i < c; i++) {
      if (i % 2 || a) { return i ? 1 : 2 }
    }
  }
  return a > 1 ? (b > 2 ? 3 : 4) : 5
}
"""

SIMPLE = "function ok(a) {\n  return a + 1\n}\n"


def edit_payload(project: Path, name: str, sid: str = "s") -> dict:
    return {
        "tool_name": "Write",
        "tool_input": {"file_path": str(project / name)},
        "cwd": str(project),
        "session_id": sid,
    }


def configure(project: Path, cfg: dict) -> None:
    (project / ".claude" / "code-guard.json").write_text(json.dumps(cfg))


def test_simple_file_is_silent(project):
    (project / "ok.js").write_text(SIMPLE)
    assert post_edit(edit_payload(project, "ok.js")) is None


def test_complex_function_reported_as_context(project):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}})
    (project / "t.js").write_text(BRANCHY)
    out = post_edit(edit_payload(project, "t.js"))
    text = out["hookSpecificOutput"]["additionalContext"]
    assert out["hookSpecificOutput"]["hookEventName"] == "PostToolUse"
    assert "WARN" in text and "tangled" in text and "CCN" in text


def test_strict_error_blocks(project):
    configure(
        project, {"level": "strict", "checks": {"complexity": {"ccn": {"warn": 2, "error": 4}}}}
    )
    (project / "t.js").write_text(BRANCHY)
    out = post_edit(edit_payload(project, "t.js"))
    assert out["decision"] == "block" and "ERROR" in out["reason"]


def test_level_off_is_silent(project):
    configure(project, {"level": "off", "checks": {"complexity": {"ccn": {"warn": 1}}}})
    (project / "t.js").write_text(BRANCHY)
    assert post_edit(edit_payload(project, "t.js")) is None


def test_delta_mode_ignores_preexisting_and_flags_worse(project):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}})
    (project / "t.js").write_text(BRANCHY)
    commit_all(project)
    assert post_edit(edit_payload(project, "t.js")) is None  # unchanged legacy function
    (project / "t.js").write_text(
        BRANCHY.replace("return a > 1", "if (c || a) { c-- }\n  return a > 1")
    )
    out = post_edit(edit_payload(project, "t.js"))
    assert out and "tangled" in out["hookSpecificOutput"]["additionalContext"]


def test_only_changed_false_reports_legacy(project):
    configure(
        project, {"checks": {"complexity": {"ccn": {"warn": 3}}}, "report": {"only_changed": False}}
    )
    (project / "t.js").write_text(BRANCHY)
    commit_all(project)
    assert post_edit(edit_payload(project, "t.js")) is not None


def test_ignore_marker(project):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 3}}}})
    (project / "t.js").write_text("// code-guard: ignore\n" + BRANCHY)
    assert post_edit(edit_payload(project, "t.js")) is None


def test_excluded_unsupported_and_outside_files_skipped(project, tmp_path):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 1}}}})
    (project / "node_modules").mkdir()
    (project / "node_modules" / "t.js").write_text(BRANCHY)
    (project / "notes.txt").write_text(BRANCHY)
    outside = tmp_path / "elsewhere.js"
    outside.write_text(BRANCHY)
    assert post_edit(edit_payload(project, "node_modules/t.js")) is None
    assert post_edit(edit_payload(project, "notes.txt")) is None
    payload = edit_payload(project, "x.js")
    payload["tool_input"]["file_path"] = str(outside)
    assert post_edit(payload) is None


def test_test_files_use_same_limits_unless_excluded(project):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 3}}}})
    (project / "a.test.js").write_text(BRANCHY)
    assert post_edit(edit_payload(project, "a.test.js")) is not None
    configure(
        project,
        {"checks": {"complexity": {"ccn": {"warn": 3}}}, "scope": {"exclude": ["**/*.test.*"]}},
    )
    assert post_edit(edit_payload(project, "a.test.js")) is None


def test_non_edit_tool_ignored(project):
    payload = edit_payload(project, "t.js")
    payload["tool_name"] = "Read"
    assert post_edit(payload) is None


BLOCK = "".join(
    f"const value{n} = compute({n}, options.get('key{n}'), fallback{n});\n" for n in range(12)
)


def dup_project(project: Path) -> None:
    (project / "a.js").write_text("// a\n" + BLOCK + "export const a = 1;\n")
    (project / "b.js").write_text("// b\nexport const b = 2;\n" + BLOCK)
    (project / "c.js").write_text("export const c = 3;\n")


def test_duplication_reported_at_stop_as_notice(project):
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    out = stop({"session_id": "s", "cwd": str(project)})
    assert (
        "systemMessage" in out
        and "a.js" in out["systemMessage"]
        and "duplication" in out["systemMessage"]
    )
    assert stop({"session_id": "s", "cwd": str(project)}) is None  # touched list was cleared


def test_duplication_strict_blocks_once(project):
    configure(project, {"level": "strict", "checks": {"duplication": {"error_lines": 5}}})
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    out = stop({"session_id": "s", "cwd": str(project)})
    assert out["decision"] == "block"
    post_edit(edit_payload(project, "b.js"))
    again = stop({"session_id": "s", "cwd": str(project), "stop_hook_active": True})
    assert "decision" not in again and "systemMessage" in again


def test_small_or_unrelated_code_is_not_duplication(project):
    (project / "a.js").write_text("const x = 1;\nconst y = 2;\n")
    (project / "b.js").write_text("const x = 1;\nconst y = 2;\n")
    post_edit(edit_payload(project, "b.js"))
    assert stop({"session_id": "s", "cwd": str(project)}) is None


def test_duplication_ignore_marker_and_disabled(project):
    dup_project(project)
    commit_all(project)
    configure(project, {"checks": {"duplication": {"enabled": False}}})
    post_edit(edit_payload(project, "b.js"))
    assert stop({"session_id": "s", "cwd": str(project)}) is None


TESTS_OFF = {"paths": [{"glob": "**/*.test.*", "checks": {"duplication": {"enabled": False}}}]}


def duplication_text(out) -> str:
    """The stop report's duplication lines ('... match <file>:...'), or '' if none."""
    text = (out or {}).get("systemMessage", "") + (out or {}).get("reason", "")
    return "\n".join(line for line in text.splitlines() if " match " in line)


@pytest.mark.parametrize("compare_scope", ["project", "touched"])
def test_path_rule_turns_duplication_off_for_matching_files(project, compare_scope):
    low = {"complexity": {"ccn": {"warn": 3, "error": 99}}}
    dup = {"duplication": {"compare_scope": compare_scope}}
    configure(project, {**TESTS_OFF, "checks": {**low, **dup}})
    (project / "a.js").write_text("// a\n" + BLOCK + "export const a = 1;\n")
    commit_all(project)
    (project / "b.test.js").write_text(BRANCHY + BLOCK)
    # The test file itself: no duplication finding, but complexity still runs on it.
    out = post_edit(edit_payload(project, "b.test.js"))
    assert "tangled" in out["hookSpecificOutput"]["additionalContext"]
    if compare_scope == "touched":
        post_edit(edit_payload(project, "a.js"))
    # A touched source file is not flagged for matching the excluded test file.
    assert duplication_text(stop({"session_id": "s", "cwd": str(project)})) == ""


@pytest.mark.parametrize("compare_scope", ["project", "touched"])
def test_path_rule_leaves_unmatched_files_checked(project, compare_scope):
    configure(project, {**TESTS_OFF, "checks": {"duplication": {"compare_scope": compare_scope}}})
    dup_project(project)
    (project / "c.test.js").write_text(BLOCK)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    if compare_scope == "touched":
        post_edit(edit_payload(project, "a.js"))
        post_edit(edit_payload(project, "c.test.js"))
    found = duplication_text(stop({"session_id": "s", "cwd": str(project)}))
    assert "match a.js" in found or "match b.js" in found
    assert "c.test.js" not in found


def test_global_duplication_off_wins_over_path_rules(project):
    rules = [{"glob": "**/*.test.*", "checks": {"duplication": {"enabled": True}}}]
    configure(project, {"paths": rules, "checks": {"duplication": {"enabled": False}}})
    dup_project(project)
    (project / "c.test.js").write_text(BLOCK)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    post_edit(edit_payload(project, "c.test.js"))
    assert duplication_text(stop({"session_id": "s", "cwd": str(project)})) == ""


def test_path_rule_thresholds_apply_to_the_matching_file(project):
    rule = {"glob": "**/*.test.*", "checks": {"duplication": {"min_lines": 20}}}
    configure(project, {"paths": [rule]})
    dup_project(project)  # a.js and b.js share a 12-line block
    (project / "c.test.js").write_text(BLOCK)
    commit_all(project)
    post_edit(edit_payload(project, "c.test.js"))
    assert duplication_text(end_turn(project)) == ""  # 12 lines is under the test's 20
    post_edit(edit_payload(project, "b.js"))
    assert "match" in duplication_text(end_turn(project))  # b.js keeps the default 6


def test_path_rule_can_lower_a_threshold_below_the_top_level(project):
    rule = {"glob": "b.js", "checks": {"duplication": {"min_lines": 6}}}
    configure(project, {"paths": [rule], "checks": {"duplication": {"min_lines": 50}}})
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    assert "match a.js" in duplication_text(end_turn(project))
    post_edit(edit_payload(project, "a.js"))
    assert duplication_text(end_turn(project)) == ""  # a.js keeps the top-level 50


def test_path_rule_error_lines_decides_severity(project):
    rule = {"glob": "**/*.test.*", "checks": {"duplication": {"error_lines": 100}}}
    configure(
        project,
        {"level": "strict", "paths": [rule], "checks": {"duplication": {"error_lines": 5}}},
    )
    dup_project(project)
    (project / "c.test.js").write_text(BLOCK)
    commit_all(project)
    post_edit(edit_payload(project, "c.test.js"))
    out = end_turn(project)
    assert "decision" not in out and "match" in duplication_text(out)  # warn, not block
    post_edit(edit_payload(project, "b.js"))
    assert end_turn(project)["decision"] == "block"


def test_both_touched_files_report_by_their_own_settings(project):
    rule = {"glob": "**/*.test.*", "checks": {"duplication": {"min_lines": 20}}}
    configure(project, {"paths": [rule]})
    (project / "a.test.js").write_text(BLOCK)
    (project / "b.js").write_text("// b\n" + BLOCK)
    commit_all(project)
    post_edit(edit_payload(project, "a.test.js"))
    post_edit(edit_payload(project, "b.js"))
    # a.test.js sorts first but its 20-line minimum hides the match, so b.js must report it.
    assert "match a.test.js" in duplication_text(end_turn(project))


def test_path_rule_level_off_skips_every_check(project):
    rule = {"glob": "**/*.test.*", "level": "off"}
    configure(project, {"paths": [rule], "checks": {"complexity": {"ccn": {"warn": 3}}}})
    (project / "a.js").write_text("// a\n" + BLOCK)
    commit_all(project)
    (project / "b.test.js").write_text(BRANCHY + BLOCK)
    assert post_edit(edit_payload(project, "b.test.js")) is None
    assert duplication_text(end_turn(project)) == ""


def test_log_file_written(project):
    configure(
        project,
        {
            "checks": {"complexity": {"ccn": {"warn": 3}}},
            "report": {"log_file": ".claude/cg.log.md"},
        },
    )
    (project / "t.js").write_text(BRANCHY)
    post_edit(edit_payload(project, "t.js"))
    assert "tangled" in (project / ".claude" / "cg.log.md").read_text()


def test_main_fails_open_on_garbage_and_bad_input():
    err = io.StringIO()
    assert main(["post-edit"], io.StringIO("{not json"), io.StringIO(), err) == 0
    assert "skipped" in err.getvalue()
    assert main(["bogus"], io.StringIO(""), io.StringIO(), io.StringIO()) == 0
    out = io.StringIO()
    assert main(["post-edit"], io.StringIO("{}"), out, io.StringIO()) == 0 and out.getvalue() == ""


def test_end_to_end_subprocess(project):
    configure(project, {"checks": {"complexity": {"ccn": {"warn": 3}}}})
    (project / "t.js").write_text(BRANCHY)
    done = subprocess.run(
        [sys.executable, "-m", "shadetree_ai_plugins_code_guard", "post-edit"],
        input=json.dumps(edit_payload(project, "t.js")),
        capture_output=True,
        text=True,
        check=True,
    )
    assert "additionalContext" in json.loads(done.stdout)["hookSpecificOutput"]


def test_config_notes_shown_alongside_edit_findings(project):
    configure(project, {"bogus": 1, "checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}})
    (project / "t.js").write_text(BRANCHY)
    out = post_edit(edit_payload(project, "t.js"))
    assert "tangled" in out["hookSpecificOutput"]["additionalContext"]
    assert "unknown key 'bogus'" in out["systemMessage"]


def test_config_notes_shown_alongside_block(project):
    configure(
        project,
        {"bogus": 1, "level": "strict", "checks": {"complexity": {"ccn": {"warn": 2, "error": 4}}}},
    )
    (project / "t.js").write_text(BRANCHY)
    out = post_edit(edit_payload(project, "t.js"))
    assert out["decision"] == "block" and "unknown key 'bogus'" in out["systemMessage"]


def test_config_notes_shown_with_stop_findings(project):
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    configure(project, {"bogus": 1})
    out = stop({"session_id": "s", "cwd": str(project)})
    assert "duplication" in out["systemMessage"] and "unknown key 'bogus'" in out["systemMessage"]


def test_config_notes_shown_at_stop_without_findings(project):
    (project / "t.js").write_text(SIMPLE)
    post_edit(edit_payload(project, "t.js"))
    configure(project, {"bogus": 1})
    out = stop({"session_id": "s", "cwd": str(project)})
    assert list(out) == ["systemMessage"] and "unknown key 'bogus'" in out["systemMessage"]


def test_crash_is_logged_to_plugin_home(home):
    main(["post-edit"], io.StringIO("{not json"), io.StringIO(), io.StringIO())
    line = (home / "logs" / "code-guard.log").read_text().splitlines()[-1]
    assert "post-edit" in line and "skipped" in line


def test_hook_survives_project_files_shadowing_stdlib(project):
    """A project's own `glob.py` / `json.py` must not replace the stdlib inside the hook."""
    hooks = json.loads((Path(__file__).parents[1] / "hooks" / "hooks.json").read_text())
    for event in ("PostToolUse", "Stop"):
        args = hooks["hooks"][event][0]["hooks"][0]["args"]
        py_args = args[args.index("python") + 1 :]
        assert py_args[0] == "-P", f"{event} hook must run python with -P"
        for name in ("glob.py", "json.py"):
            (project / name).write_text("raise ImportError('shadowed stdlib')\n")
        (project / "ok.js").write_text(SIMPLE)
        payload = json.dumps(edit_payload(project, "ok.js"))
        done = subprocess.run(
            [sys.executable, *py_args], cwd=project, input=payload, capture_output=True, text=True
        )
        assert done.returncode == 0, done.stderr
        assert "Traceback" not in done.stderr


# --- outcomes: what happened after a report, and `stats` ---

LOW = {"checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}}


def end_turn(project, sid="s"):
    return stop({"session_id": sid, "cwd": str(project)})


def events(home):
    path = home / "state" / "events.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def write_and_edit(project, name, text, sid="s"):
    (project / name).write_text(text)
    return post_edit(edit_payload(project, name, sid))


def test_fix_after_report_is_summarized_with_before_and_after(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", "function tangled(a) {\n  return a\n}\n")
    out = end_turn(project)
    text = out["systemMessage"]
    assert "code-guard this turn: 1 flagged, 1 fixed, 0 still open" in text
    assert "fixed     tangled (t.js)  CCN 9 → CCN 1" in text
    kinds = [(e["event"], e["symbol"], e["project"]) for e in events(home)]
    assert kinds == [("flagged", "tangled", str(project)), ("fixed", "tangled", str(project))]
    assert end_turn(project) is None  # the turn's events were cleared


def test_unfixed_finding_stays_open_and_resolves_in_a_later_turn(project):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", BRANCHY + "\n// still tangled\n")  # still reported: no event
    assert "1 flagged, 1 still open" in end_turn(project)["systemMessage"]
    write_and_edit(project, "t.js", SIMPLE)
    text = end_turn(project)["systemMessage"]
    assert "code-guard this turn: 1 fixed, 0 still open" in text
    assert "tangled (t.js)  CCN 9 → removed" in text


def test_ignore_marker_counts_as_silenced_not_fixed(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", "// code-guard: ignore\n" + BRANCHY)
    text = end_turn(project)["systemMessage"]
    assert "1 flagged, 1 silenced, 0 still open" in text
    assert "silenced  tangled (t.js)  CCN 9 → CCN 9" in text
    assert [e["event"] for e in events(home)] == ["flagged", "silenced"]


def test_sessions_track_separately(project):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY, sid="one")
    write_and_edit(project, "t.js", SIMPLE, sid="two")  # never flagged in "two"
    assert end_turn(project, "two") is None
    assert "1 flagged, 1 still open" in end_turn(project, "one")["systemMessage"]


def test_turn_summary_off_hides_summary_but_keeps_history(project, home):
    configure(project, {**LOW, "report": {"turn_summary": "off"}})
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", SIMPLE)
    assert end_turn(project) is None
    assert [e["event"] for e in events(home)] == ["flagged", "fixed"]


def test_duplication_fixed_in_a_later_turn(project):
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    first = end_turn(project)["systemMessage"]
    assert "duplication" in first and "1 flagged, 1 still open" in first
    write_and_edit(project, "b.js", "// b\nexport const b = 2;\n")
    text = end_turn(project)["systemMessage"]
    assert "1 fixed, 0 still open" in text and "fixed     b.js" in text


def test_summary_rides_along_with_a_stop_block(project):
    configure(project, {"level": "strict", "checks": {"duplication": {"error_lines": 5}}})
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    out = end_turn(project)
    assert out["decision"] == "block" and "1 flagged" in out["systemMessage"]


def run_stats(args, monkeypatch, cwd):
    monkeypatch.chdir(cwd)
    out = io.StringIO()
    code = main(["stats", *args], io.StringIO(""), out, io.StringIO())
    return code, out.getvalue()


def test_stats_reports_totals_fixes_and_files(project, home, monkeypatch):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", SIMPLE)
    write_and_edit(project, "u.js", BRANCHY)
    end_turn(project)
    code, text = run_stats([], monkeypatch, project)
    assert code == 0
    assert f"code-guard: last 30 days in {project}" in text
    assert "flagged 2, fixed 1, silenced 0, unresolved 1" in text
    assert "complexity  flagged 2, fixed 1, silenced 0" in text
    assert "fixed     tangled (t.js)  CCN 9 → removed" in text
    assert "most flagged:" in text and "1  t.js" in text and "1  u.js" in text
    assert f"history: {home / 'state' / 'events.jsonl'}" in text


def test_stats_filters_by_project_and_days(project, tmp_path, monkeypatch):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    other = tmp_path / "other"
    other.mkdir()
    _, text = run_stats([], monkeypatch, other)
    assert "nothing flagged in" in text and str(other) in text
    _, text = run_stats(["--all", "--days", "7"], monkeypatch, other)
    assert "last 7 days in every project" in text and "flagged 1" in text


def test_stats_rejects_bad_arguments(project, monkeypatch):
    for args in (["--days"], ["--days", "0"], ["--bogus"], ["--days", "²"]):
        code, text = run_stats(args, monkeypatch, project)
        assert code == 1 and "usage:" in text


def test_events_without_a_home_fail_open(project, monkeypatch, capsys):
    monkeypatch.delenv("AI_SHARED_STATE_HOME")
    monkeypatch.setattr("os.path.expanduser", lambda p: p)
    configure(project, LOW)
    (project / "t.js").write_text(BRANCHY)
    err = io.StringIO()
    payload = io.StringIO(json.dumps(edit_payload(project, "t.js")))
    assert main(["post-edit"], payload, io.StringIO(), err) == 0
    assert "NoPluginData" in err.getvalue()
    assert len(err.getvalue().splitlines()) == 1 and capsys.readouterr().err == ""


def ask_for_toast(home, sid="s", asked_s=None):
    """What code-guard's mod writes before the Stop hook runs: it will show the summary."""
    path = home / "state" / "toast" / f"{sid}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"asked": round((asked_s or time.time()) * 1000)}))
    return path


def test_stats_json_is_the_panels_data(project, home, monkeypatch):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", SIMPLE)
    write_and_edit(project, "u.js", BRANCHY)
    end_turn(project)
    code, text = run_stats(["--json", "--days", "7"], monkeypatch, project)
    data = json.loads(text)
    assert code == 0 and data["days"] == 7 and data["project"] == str(project)
    assert data["totals"] == {"flagged": 2, "fixed": 1, "silenced": 0, "unresolved": 1}
    assert data["checks"] == {"complexity": {"flagged": 2, "fixed": 1, "silenced": 0}}
    recent = data["recent"][0]
    assert recent["who"] == "tangled (t.js)" and recent["change"] == "CCN 9 → removed"
    assert {m["path"] for m in data["most_flagged"]} == {"t.js", "u.js"}
    assert data["history"] == str(home / "state" / "events.jsonl")
    _, text = run_stats(["--json", "--all"], monkeypatch, project)
    assert json.loads(text)["project"] is None


def test_turn_summary_goes_to_the_mods_toast_when_it_asked(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", SIMPLE)
    path = ask_for_toast(home)
    assert end_turn(project) is None
    handed = json.loads(path.read_text())
    assert "1 flagged, 1 fixed, 0 still open" in handed["text"] and "asked" in handed
    summary = handed["summary"]
    assert (summary["flagged"], summary["fixed"], summary["still_open"]) == (1, 1, 0)
    [item] = summary["items"]  # flagged then fixed in one turn shows once, as fixed
    assert item["event"] == "fixed" and item["path"] == "t.js"
    for before, after in item["metrics"].values():
        assert after is None or after < before


def test_findings_still_reach_chat_when_the_summary_is_toasted(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    ask_for_toast(home)
    out = end_turn(project)
    assert out is None or "this turn" not in out.get("systemMessage", "")
    handed = json.loads((home / "state" / "toast" / "s.json").read_text())
    assert "1 flagged, 1 still open" in handed["text"]


def test_turn_summary_falls_back_to_chat_without_a_fresh_ask(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    path = ask_for_toast(home, asked_s=time.time() - 600)  # a mod that stopped long ago
    assert "1 flagged" in end_turn(project)["systemMessage"]
    assert "text" not in json.loads(path.read_text())
    write_and_edit(project, "t.js", SIMPLE)
    path.write_text(json.dumps({"asked": round(time.time() * 1000), "text": "last turn's"}))
    assert "1 fixed" in end_turn(project)["systemMessage"]  # an answered ask is not a new one


def test_turn_summary_chat_ignores_the_mod(project, home):
    configure(project, {**LOW, "report": {"turn_summary": "chat"}})
    write_and_edit(project, "t.js", BRANCHY)
    write_and_edit(project, "t.js", SIMPLE)
    path = ask_for_toast(home)
    assert "1 fixed" in end_turn(project)["systemMessage"]
    assert "text" not in json.loads(path.read_text())


def test_bad_turn_summary_value_warns_and_toasts(project, home):
    configure(project, {**LOW, "report": {"turn_summary": True}})
    write_and_edit(project, "t.js", BRANCHY)
    ask_for_toast(home)
    text = end_turn(project)["systemMessage"]
    assert "report.turn_summary must be one of toast, chat, off" in text
    assert "this turn" not in text


# --- bookkeeping failures never drop findings ---


def fail_with(exc):
    def step(*_args, **_kwargs):
        raise exc

    return step


def test_post_edit_findings_survive_a_failing_outcomes_step(project, monkeypatch, capsys):
    configure(project, LOW)
    monkeypatch.setattr(outcomes, "track", fail_with(OSError("disk full")))
    out = write_and_edit(project, "t.js", BRANCHY)
    assert "tangled" in out["hookSpecificOutput"]["additionalContext"]
    assert capsys.readouterr().err == "code-guard: outcomes skipped (OSError: disk full)\n"


def test_post_edit_strict_block_survives_a_failing_outcomes_step(project, monkeypatch, capsys):
    configure(
        project, {"level": "strict", "checks": {"complexity": {"ccn": {"warn": 2, "error": 4}}}}
    )
    monkeypatch.setattr(outcomes, "track", fail_with(OSError("disk full")))
    out = write_and_edit(project, "t.js", BRANCHY)
    assert out["decision"] == "block" and "tangled" in out["reason"]
    assert capsys.readouterr().err == "code-guard: outcomes skipped (OSError: disk full)\n"


@pytest.mark.parametrize(
    ("owner", "name", "what"),
    [
        (outcomes, "track", "outcomes"),
        (runner, "_turn_summary", "turn summary"),
        (session, "prune", "session prune"),
        (toast, "prune", "toast prune"),
    ],
)
def test_stop_report_survives_a_failing_bookkeeping_step(
    project, monkeypatch, capsys, owner, name, what
):
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    monkeypatch.setattr(owner, name, fail_with(OSError("disk full")))
    out = end_turn(project)
    assert "duplication" in out["systemMessage"] and "a.js" in out["systemMessage"]
    assert capsys.readouterr().err == f"code-guard: {what} skipped (OSError: disk full)\n"


def test_stop_strict_block_survives_every_bookkeeping_step_failing(project, monkeypatch, capsys):
    configure(project, {"level": "strict", "checks": {"duplication": {"error_lines": 5}}})
    dup_project(project)
    commit_all(project)
    post_edit(edit_payload(project, "b.js"))
    steps = ((outcomes, "track"), (runner, "_turn_summary"), (session, "prune"), (toast, "prune"))
    for owner, name in steps:
        monkeypatch.setattr(owner, name, fail_with(OSError("disk full")))
    out = end_turn(project)
    assert out["decision"] == "block" and "duplication" in out["reason"]
    assert sorted(capsys.readouterr().err.splitlines()) == [
        f"code-guard: {what} skipped (OSError: disk full)"
        for what in ("outcomes", "session prune", "toast prune", "turn summary")
    ]


def test_no_home_in_bookkeeping_still_skips_the_hook_with_one_note(project, monkeypatch, capsys):
    configure(project, LOW)
    (project / "t.js").write_text(BRANCHY)
    monkeypatch.setattr(outcomes, "track", fail_with(NoPluginData("no home")))
    err, out = io.StringIO(), io.StringIO()
    payload = io.StringIO(json.dumps(edit_payload(project, "t.js")))
    assert main(["post-edit"], payload, out, err) == 0
    assert err.getvalue() == "code-guard: skipped (NoPluginData: no home)\n"
    assert out.getvalue() == "" and capsys.readouterr().err == ""


# --- same-named functions are distinct findings ---

TWO_INITS = """\
class First:
    def __init__(self, a, b, c):
        if a and b:
            for i in range(c):
                if i % 2 or a:
                    return
        self.x = 1 if a else (2 if b else 3)


class Second:
    def __init__(self, a, b, c):
        if a and b:
            for i in range(c):
                if i % 2 or a:
                    return
        self.x = 1 if a else (2 if b else 3)
"""

SECOND_SIMPLE = TWO_INITS[: TWO_INITS.index("class Second")] + (
    "class Second:\n    def __init__(self, a):\n        self.x = a\n"
)


def pending_idents(home, sid="s"):
    return {
        ident
        for path in (home / "state" / "sessions" / sid / "pending").glob("*.json")
        for ident in json.loads(path.read_text())
    }


def test_same_named_functions_are_flagged_separately(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.py", TWO_INITS)
    flagged = [(e["event"], e["symbol"], e["line"]) for e in events(home)]
    assert flagged == [("flagged", "__init__", 2), ("flagged", "__init__", 11)]
    assert pending_idents(home) == {"complexity:t.py:__init__", "complexity:t.py:__init__#1"}


def test_fixing_the_second_same_named_function_leaves_the_first_open(project, home):
    configure(project, LOW)
    write_and_edit(project, "t.py", TWO_INITS)
    out = write_and_edit(project, "t.py", SECOND_SIMPLE)
    assert "__init__" in out["hookSpecificOutput"]["additionalContext"]
    later = [(e["event"], e["symbol"], e["line"]) for e in events(home)[2:]]
    assert later == [("fixed", "__init__", 11)]
    assert pending_idents(home) == {"complexity:t.py:__init__"}
    assert "2 flagged, 1 fixed, 1 still open" in end_turn(project)["systemMessage"]


# --- malformed pending records ---


@pytest.mark.parametrize(
    "bad",
    [
        [1, 2],
        "not an object",
        {"complexity:t.js:gone": "not an object"},
        {"complexity:t.js:gone": {"path": "t.js", "line": 1}},  # no "check"
    ],
)
def test_malformed_pending_record_does_not_break_the_hooks(project, home, capsys, bad):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    (record,) = (home / "state" / "sessions" / "s" / "pending").glob("*.json")
    record.write_text(json.dumps(bad))
    out = write_and_edit(project, "t.js", BRANCHY + "\n// still tangled\n")
    assert "tangled" in out["hookSpecificOutput"]["additionalContext"]
    assert "still open" in end_turn(project)["systemMessage"]
    assert capsys.readouterr().err == ""


# --- unusable history lines ---


def test_stats_skips_history_lines_without_a_usable_timestamp(project, home, monkeypatch):
    configure(project, LOW)
    write_and_edit(project, "t.js", BRANCHY)
    path = home / "state" / "events.jsonl"
    good = json.loads(path.read_text())
    with path.open("a") as f:
        for ts in ("yesterday", None, float("nan"), float("inf"), [1]):
            f.write(json.dumps({**good, "ts": ts}) + "\n")
    code, text = run_stats([], monkeypatch, project)
    assert code == 0 and "flagged 1, fixed 0, silenced 0, unresolved 1" in text
    code, text = run_stats(["--json"], monkeypatch, project)
    assert code == 0 and json.loads(text)["totals"]["flagged"] == 1
