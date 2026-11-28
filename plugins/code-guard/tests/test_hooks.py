import io
import json
import subprocess
import sys
from pathlib import Path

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


def test_non_utf8_legacy_toml_layer_is_ignored_and_checks_still_run(project):
    legacy = project / ".claude" / "code-guard.toml"
    legacy.write_bytes(b'level = "\xff"')
    (project / ".claude" / "code-guard.local.json").write_text(
        json.dumps({"checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}})
    )
    (project / "t.js").write_text(BRANCHY)
    text = post_edit(edit_payload(project, "t.js"))["hookSpecificOutput"]["additionalContext"]
    assert "tangled" in text
    assert legacy.is_file() and not (project / ".claude" / "code-guard.json").exists()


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
