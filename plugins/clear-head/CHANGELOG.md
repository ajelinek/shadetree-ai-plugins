# Changelog

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/clear-head-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/clear-head/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/clear-head/` (state/<owner>-<repo>/state.db and env.json). Earlier data is not moved; the plugin starts fresh.
- New `gtd-state envs` prints every environment with local state as JSON, with its full `owner/repo`. Each environment folder now records that in `env.json`, written atomically whenever it is missing; `envs` lists only folders that have it. The skill uses `envs` instead of a hard-coded state path to find environments.
- Doctor reports the state database in use (`gtd-state path`) and whether it existed.
- `GTD_LEASE_MINUTES` is documented as a test/debug override, not a user setting. The README's data section now follows the shared "Your data" shape.
- `gtd-state` expands a literal leading `~` in `SHADETREE_AI_PLUGINS_HOME` (bare `~` or `~/...`) to your home folder, as the other plugins do.
- `GTD_STATE_DIR` is removed. Set `SHADETREE_AI_PLUGINS_HOME` to move the whole plugin-home root (the evals use it to keep state in their outputs folder).

## 0.1.0 — 2026-11-25

- Packaged the GTD skill from `gtd-with-claude` as the skills-only `clear-head` plugin, with setup, doctor, capture, cleanup, weekly review, and engage modes, the bundled `gtd-state` script, environment templates, and evals.
