# Changelog

## 0.2.0 — 2026-11-27

Configuration is JSON and all plugin data sits under the shared plugin home.

- Config layers are now JSON: bundled `defaults.toml` -> `defaults.json`;
  `~/.shadetree-ai-plugins/code-guard/config.toml` -> `~/.shadetree-ai-plugins/code-guard/config.json`;
  `<project>/.claude/code-guard.toml` -> `<project>/.claude/code-guard.json`;
  `<project>/.claude/code-guard.local.toml` -> `<project>/.claude/code-guard.local.json`.
  Each old file is converted once, only when the JSON file doesn't exist yet, and renamed to
  `<name>.toml.migrated` (never deleted). Commit the new project file; gitignore the new
  `.local.json` and the `.migrated` files.
- Session records moved from `~/.shadetree-ai-plugins/code-guard/sessions/` to
  `~/.shadetree-ai-plugins/code-guard/state/sessions/` (moved once). Each edited file is now its
  own record, `state/sessions/<session>/<hash>.json`, so parallel edits no longer lose entries;
  week-old session folders (and old single-file records) are pruned at Stop.
- The home honors `SHADETREE_AI_PLUGINS_HOME` the same way the other plugins do (`~` expanded,
  value used as given). Removed `CODE_GUARD_STATE_DIR`.
- New `doctor` command (`python -m shadetree_ai_plugins_code_guard doctor`): prints the home,
  each config layer as ok, missing or invalid, `CODE_GUARD_LEVEL` and the effective level. The
  skill runs it when you ask whether code-guard is set up.
- New `set <user|project|local> <dotted.key> <json-value>` command. The skill uses it to change
  settings for you: ask in plain words and it edits one key in the right layer, keeping your
  other keys, and refuses to touch an invalid file.
- Config warnings (unknown keys, an invalid file, the one-time TOML conversion note) now show
  next to findings, at Stop too, instead of only when there was nothing else to report. At
  Stop they also show on their own when there are no findings.
- All writes inside the home and the TOML conversion are atomic (unique temp file, fsync,
  replace).
- When a hook skips because of its own error, it also appends one line to
  `~/.shadetree-ai-plugins/code-guard/logs/code-guard.log` (kept under 256 KB).

## 0.1.0 — unreleased

Initial build. Complexity check (PostToolUse) and duplication check (Stop), layered config,
severity levels, delta mode, ignore marker. Not yet registered in the marketplace.
- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.
