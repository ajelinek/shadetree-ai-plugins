# Changelog

## 0.11.0 — 2026-12-20

- `paths` rules now apply to the duplication check, as they already did to complexity. Before, it read only the top-level settings and silently ignored a rule's `checks.duplication`.
  - `{"glob": "**/*.test.*", "checks": {"duplication": {"enabled": false}}}` turns it off for matching files: they are not reported and are left out of the comparison set, so a source file is not flagged for duplicating one. Complexity still runs on them.
  - `min_lines`, `min_tokens`, `error_lines` and `ignore_same_file` can differ per path, e.g. a higher threshold for tests. A match is judged by the settings of the touched file it is reported in. `compare_scope` and `max_project_files` stay top-level.
- A file whose `paths` rule sets `level: off` is now also left out of the duplication comparison set, not only skipped when touched.

## 0.10.0 — 2026-12-01

- Works behind a package mirror. The hooks no longer run uv with `--locked`, which rejected the shipped `uv.lock` on any machine whose uv points at a different index (Artifactory, a corporate proxy), so every edit failed with no message. Dependencies are pinned to exact versions in `pyproject.toml` instead (`lizard==1.26.1`, `pathspec==1.1.1`, `pygments==2.21.0`).
- Setup failures show once. At session start the uv check now installs the dependencies (`uv sync`) and, if that fails, shows uv's error and the command to retry, instead of the hooks failing silently on every edit.

## 0.9.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/code-guard/` (was `~/.shadetree-ai-plugins/code-guard/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.8.0 — 2026-11-30

- Runs in Codex. `.codex-plugin/plugin.json` points Codex at `hooks/codex.json`, which holds the same hooks as one shell string each, without the Claude Code mod. Codex rejects the `modules` key and ignores `args`. Claude Code doesn't read either file.
- The edit check reads Codex's `apply_patch` calls: every file the patch adds or updates is checked, a moved file under its new name, deleted files skipped. A relative path is taken from the tool's `cwd`.
- The skill gives the plugin folder as a path relative to the skill instead of `${CLAUDE_PLUGIN_ROOT}`, which Codex doesn't fill in.

## 0.7.1 — 2026-11-30

- README rewritten for people installing the plugin with a screenshot.

## 0.7.0 — 2026-11-29

- The end-of-turn summary in Claude Code is now a colored, bordered row placed in the transcript instead of a one-line toast: counts in color (fixed green, flagged yellow, still open red), then each finding with its metrics before → after, marked ▼ (better), ▲ (worse) or = (same). A finding flagged and fixed in the same turn is listed once, as fixed.
- Where no row can be placed, the summary is still toasted, now joined into one line (a toast draws no line breaks, which showed as `�`).
- Outcome records in `state/events.jsonl` gain `metrics`: each flagged metric as `[before, after]`.

## 0.6.0 — 2026-11-29

- Data moves to `~/.shadetree-ai-plugins/code-guard/`, the folder every ShadeTree plugin shares and the storage plugin serves, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). `SHADETREE_AI_PLUGINS_HOME` moves the root. Earlier data is not moved; the plugin starts fresh.
- The skill's `doctor`, `set` and `stats` commands find the home themselves; nothing is passed in.
- The mod finds the home from `HOME` in Claude's environment, and runs `stats` without overriding its environment.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 0.5.0 — 2026-11-29

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}`, which every hook is given, instead of `~/.shadetree-ai-plugins/code-guard/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope (`--keep-data` keeps it).
- The skill runs `doctor` and `set` with the same data folder the hooks get; run without it, they say so and change nothing.
- `SHADETREE_AI_PLUGINS_HOME` is no longer read.
- Tracks what happens after a report: each finding shown to Claude is checked again on the next edit of its file, and counted as fixed (with its metrics then and now) or silenced (a `code-guard: ignore` comment appeared).
- End-of-turn summary for the user: `code-guard this turn: N flagged, N fixed, N silenced, N still open`, plus each fix's before → after.
- New `stats` command (`--days N`, `--all`, `--json`) and skill step: totals, recent fixes and most-flagged files from `state/events.jsonl`.
- New mod (`hooks/register.tsx`, a TypeScript hooks module beside the Python hooks): the end-of-turn summary shows as a toast in Claude Code instead of a chat line, falling back to the chat where the mod doesn't run. `report.turn_summary` is now `toast` (default), `chat` or `off`.
- New `/code-guard-stats` panel: the `stats` numbers drawn beside the chat, with this project / all projects and 7 / 30 / 90 days, kept out of the conversation.
- Hooks and the skill's command run Python with `-P`, so a file in the project named like a standard-library module (`glob.py`, `json.py`) no longer crashes the hook before it can fail open. The internal `glob` module is renamed `pathglob`.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/code-guard/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/code-guard-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/code-guard/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

Configuration is JSON and all plugin data sits under the shared plugin home.

- Data now lives in `~/.shadetree-ai-plugins/code-guard/` (config.json, state/, logs/), and
  every config layer is JSON (bundled `defaults.json`, `<project>/.claude/code-guard.json`,
  `<project>/.claude/code-guard.local.json`). Earlier data is not moved; the plugin starts fresh.
- Each edited file is now its own session record, `state/sessions/<session>/<hash>.json`, so
  parallel edits no longer lose entries; week-old session folders are pruned at Stop.
- The home honors `SHADETREE_AI_PLUGINS_HOME` the same way the other plugins do (`~` expanded,
  value used as given). Removed `CODE_GUARD_STATE_DIR`.
- New `doctor` command (`python -m shadetree_ai_plugins_code_guard doctor`): prints the home,
  each config layer as ok, missing or invalid, `CODE_GUARD_LEVEL` and the effective level. The
  skill runs it when you ask whether code-guard is set up.
- New `set <user|project|local> <dotted.key> <json-value>` command. The skill uses it to change
  settings for you: ask in plain words and it edits one key in the right layer, keeping your
  other keys, and refuses to touch an invalid file.
- Config warnings (unknown keys, an invalid file) now show next to findings, at Stop too,
  instead of only when there was nothing else to report. At Stop they also show on their own
  when there are no findings.
- All writes inside the home are atomic (unique temp file, fsync, replace).
- When a hook skips because of its own error, it also appends one line to
  `~/.shadetree-ai-plugins/code-guard/logs/code-guard.log` (kept under 256 KB).

## 0.1.0 — unreleased

Initial build. Complexity check (PostToolUse) and duplication check (Stop), layered config,
severity levels, delta mode, ignore marker. Not yet registered in the marketplace.
- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.
