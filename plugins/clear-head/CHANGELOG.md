# Changelog

## 0.2.0 — 2026-11-27

- Local state moved to the shared plugin home: `~/.local/state/gtd/<owner>-<repo>/state.db` -> `~/.shadetree-ai-plugins/clear-head/state/<owner>-<repo>/state.db`. `gtd-state` moves existing environment folders once on first use, into whichever root is in use (default or `SHADETREE_AI_PLUGINS_HOME`), and never overwrites one that already exists at the new location.
- New `gtd-state envs` prints every environment with local state as JSON, with its full `owner/repo`. Each environment folder now records that in `env.json`, written atomically whenever it is missing; an older folder without one is listed by folder name and marked `"guessed": true`. The skill uses `envs` instead of a hard-coded state path to find environments.
- Doctor reports the state database in use (`gtd-state path`), whether it existed, and whether `~/.local/state/gtd/` still holds anything.
- `GTD_LEASE_MINUTES` is documented as a test/debug override, not a user setting. The README's data section now follows the shared "Your data" shape.
- `gtd-state` expands a literal leading `~` in `SHADETREE_AI_PLUGINS_HOME` (bare `~` or `~/...`) to your home folder, as the other plugins do.
- `GTD_STATE_DIR` is removed. Set `SHADETREE_AI_PLUGINS_HOME` to move the whole plugin-home root (the evals use it to keep state in their outputs folder).

## 0.1.0 — 2026-11-25

- Packaged the GTD skill from `gtd-with-claude` as the skills-only `clear-head` plugin, with setup, doctor, capture, cleanup, weekly review, and engage modes, the bundled `gtd-state` script, environment templates, and evals.
