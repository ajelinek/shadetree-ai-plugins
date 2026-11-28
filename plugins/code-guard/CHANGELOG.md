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
  `~/.shadetree-ai-plugins/code-guard/state/sessions/` (moved once, on first use).
- The home honors `SHADETREE_AI_PLUGINS_HOME`. Removed `CODE_GUARD_STATE_DIR`.
- The skill now changes settings for you: ask in plain words and it edits the right layer,
  keeping your other keys.

## 0.1.0 — unreleased

Initial build. Complexity check (PostToolUse) and duplication check (Stop), layered config,
severity levels, delta mode, ignore marker. Not yet registered in the marketplace.
- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.
