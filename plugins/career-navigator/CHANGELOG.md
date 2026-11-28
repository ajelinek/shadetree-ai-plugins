# Changelog

## 0.2.0 — 2026-11-27

- Storage now follows the shared plugin-home layout under
  `~/.shadetree-ai-plugins/career-navigator/` (honors `SHADETREE_AI_PLUGINS_HOME`).
  On first use the old flat files move once, never overwriting existing data:
  - `~/.shadetree-ai-plugins/career-navigator/student_profile.json` ->
    `~/.shadetree-ai-plugins/career-navigator/state/student_profile.json`
  - `~/.shadetree-ai-plugins/career-navigator/student_preferences.json` ->
    `~/.shadetree-ai-plugins/career-navigator/state/student_preferences.json`
  - a `"preferences"` key in `config.json` (from pre-release 0.2.0 builds) moves
    once to `state/student_preferences.json` when that file is absent, and the
    key is then removed from `config.json`.
- The server log moved from
  `~/.shadetree-ai-plugins/shadetree-ai-plugins-career-navigator/shadetree-ai-plugins-career-navigator.log` to
  `~/.shadetree-ai-plugins/career-navigator/logs/shadetree-ai-plugins-career-navigator.log`.
  The old log moves once, under the same name, at server startup before the new
  log opens, and its emptied directory is removed.
- The legacy move runs once at server startup instead of on every profile or
  preferences access. When the `"preferences"` key was the only thing in
  `config.json`, the emptied `config.json` is deleted (the plugin has no
  settings). An invalid `config.json` is never rewritten.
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
