# code-guard

Hooks that check the code Claude writes and report problems back to Claude.

| When | Check | What it flags |
|---|---|---|
| After every Write/Edit | **complexity** (lizard, ~30 languages) | cyclomatic complexity, function length, parameter count, optional nesting and cognitive complexity, file length |
| End of each turn | **duplication** | blocks of code copied between files touched this turn and the rest of the project |

Only what the current work made worse is reported (delta mode, using `git show HEAD:<file>`).
Findings carry a `warn` or `error` severity; a `level` preset (`off`, `info`, `warn`, `strict`)
decides whether they are logged, shown to Claude, or must be fixed. Configuration is layered JSON;
see `skills/code-guard/SKILL.md` and `src/shadetree_ai_plugins_code_guard/defaults.json`.

Needs `uv` on `PATH` (a SessionStart hook says so if it's missing). The hooks never block Claude
because of their own failure: any error is swallowed and the hook exits 0.

Ask Claude whether code-guard is set up and it runs the `doctor` command, which prints the home,
each config layer as ok, missing or invalid, and the effective level. Ask it to change a setting
and it runs `set`, which edits one key in the right layer and keeps the rest.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/code-guard/` (set
`SHADETREE_AI_PLUGINS_HOME` to move the root), shared by Claude and Codex:

- `config.json` — your user-wide settings (optional); the skill changes them for you
- `state/` — `sessions/`: the files edited in each session, one small record per file, cleared
  at the end of each turn and pruned after a week
- `logs/` — `code-guard.log`: one line each time a hook skips because of its own error (kept
  under 256 KB)

Per-project settings live in `<project>/.claude/code-guard.json` (commit it) and
`<project>/.claude/code-guard.local.json` (just you). If you set `report.log_file`, findings are
also appended to that project-relative file; it is off by default and, apart from the settings
files above, the only file code-guard writes outside the home.

Uninstalling the plugin keeps this folder. For a clean removal, delete
`~/.shadetree-ai-plugins/code-guard/`.

Limits: lizard is a tokenizer, not a full parser, so exotic syntax can be miscounted. Duplication
finds exact copies after whitespace normalization; renamed-variable copies are not detected yet.
Design: `docs/code-guard-design.md`.
