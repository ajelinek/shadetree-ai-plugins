# Changelog

## 0.5.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/career-navigator/` (was `~/.shadetree-ai-plugins/career-navigator/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.4.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/career-navigator/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/career-navigator-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/career-navigator/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/career-navigator/` (config.json, state/,
  logs/; honors `SHADETREE_AI_PLUGINS_HOME`). Earlier data is not moved; the plugin
  starts fresh.
- New `check_setup` tool: the plugin home, `config.json` status (`exists`,
  `valid`), the `state` and `logs` directories, and which state files exist.
  Start with it; `career_status` now also returns `home`.
- JSON files are now written atomically.
- Removed the `SHADETREE_AI_PLUGINS_CAREER_NAVIGATOR_PROFILE_PATH` and
  `SHADETREE_AI_PLUGINS_CAREER_NAVIGATOR_PREFERENCES_PATH` overrides; set
  `SHADETREE_AI_PLUGINS_HOME` to relocate all plugin data instead. The
  test-only `SHADETREE_AI_PLUGINS_CAREER_NAVIGATOR_ONET_PATH` override is gone too.
- Tests run against a temporary plugin home (`tests/conftest.py`) and never
  write to the real one.
- README "Your data" section documents the layout; the home survives uninstall.

## 0.1.3 — 2026-11-26

- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.

## 0.1.2 — 2026-11-19

- Added the ShadeTree IT icon (`.claude-plugin/icon.png`).

## 0.1.1 -- 2026-11-01

- Bundle shared helpers and the startup hook as real files rather than
  checkout-relative symlinks. Git marketplace installs that copy only this
  plugin no longer lose `shadetree_ai_plugins_common` or `check_uv.py`.

## 0.1.0

Initial release.
