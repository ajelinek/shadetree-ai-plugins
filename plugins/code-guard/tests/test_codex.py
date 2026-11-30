"""Running under Codex: its manifest and hooks file, and edits that arrive as `apply_patch`."""

import json
from pathlib import Path

from shadetree_ai_plugins_code_guard import runner, session
from shadetree_ai_plugins_code_guard.runner import post_edit

PLUGIN = Path(__file__).resolve().parents[1]


def branchy(name: str) -> str:
    """A JS function with CCN 6, over the warn limit the tests set."""
    arms = "".join(f"  if (a == {i}) return {i}\n" for i in range(5))
    return f"function {name}(a) {{\n{arms}  return -1\n}}\n"


def configure(project: Path) -> None:
    cfg = {"checks": {"complexity": {"ccn": {"warn": 3, "error": 99}}}}
    (project / ".claude" / "code-guard.json").write_text(json.dumps(cfg))


def patch_payload(cwd: Path, *lines: str) -> dict:
    """A Codex PostToolUse payload for an `apply_patch` edit."""
    patch = "\n".join(("*** Begin Patch", *lines, "*** End Patch", ""))
    return {
        "tool_name": "apply_patch",
        "tool_input": {"command": patch},
        "cwd": str(cwd),
        "session_id": "s",
    }


def test_patch_targets_keep_added_updated_and_moved_files():
    patch = patch_payload(
        Path("."),
        "*** Add File: new.js",
        "+x",
        "*** Update File: old.js",
        "*** Move to: moved.js",
        "@@",
        "*** Delete File: gone.js",
        "*** Update File: new.js",
    )["tool_input"]["command"]
    assert runner._patch_targets(patch) == ["new.js", "moved.js"]


def test_patch_checks_every_file_it_writes(project):
    configure(project)
    (project / "a.js").write_text(branchy("tangled"))
    (project / "b.js").write_text(branchy("knotted"))
    out = post_edit(patch_payload(project, "*** Add File: a.js", "*** Update File: b.js"))
    text = out["hookSpecificOutput"]["additionalContext"]
    assert "tangled" in text and "knotted" in text
    assert sorted(Path(p).name for p in session.pop("s")) == ["a.js", "b.js"]


def test_patch_paths_are_relative_to_cwd(project):
    configure(project)
    (project / "src").mkdir()
    (project / "src" / "t.js").write_text(branchy("tangled"))
    assert post_edit(patch_payload(project / "src", "*** Update File: t.js")) is not None


def test_patch_that_only_deletes_is_ignored(project):
    assert post_edit(patch_payload(project, "*** Delete File: t.js")) is None


def load(rel: str) -> dict:
    return json.loads((PLUGIN / rel).read_text())


def handlers(hooks_file: dict) -> dict[str, list[dict]]:
    return {
        event: [h for group in groups for h in group["hooks"]]
        for event, groups in hooks_file["hooks"].items()
    }


def as_one_string(handler: dict) -> str:
    """A Claude Code `command` + `args` handler as the shell string Codex runs."""
    words = [handler["command"], *handler.get("args", [])]
    quoted = (f'"{w}"' if "PLUGIN_ROOT" in w else w for w in words)
    return " ".join(quoted).replace("CLAUDE_PLUGIN_ROOT", "PLUGIN_ROOT")


def test_codex_manifest_matches_claude_manifest():
    claude, codex = load(".claude-plugin/plugin.json"), load(".codex-plugin/plugin.json")
    assert (codex["name"], codex["version"]) == (claude["name"], claude["version"])
    assert codex["hooks"] == "./hooks/codex.json"


def test_codex_hooks_file_has_only_keys_codex_accepts():
    # Codex parses a hooks file with deny_unknown_fields: any other top-level key drops every hook.
    assert set(load("hooks/codex.json")) <= {"description", "hooks"}


def test_codex_hooks_run_the_same_commands_as_one_string():
    claude, codex = handlers(load("hooks/hooks.json")), handlers(load("hooks/codex.json"))
    assert codex.keys() == claude.keys()
    for event, wanted in claude.items():
        assert [h["command"] for h in codex[event]] == [as_one_string(h) for h in wanted], event
        assert [h.get("timeout") for h in codex[event]] == [h.get("timeout") for h in wanted]
        assert all("args" not in h for h in codex[event])
