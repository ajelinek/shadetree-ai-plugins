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

## Data location

Everything code-guard keeps lives in `~/.shadetree-ai-plugins/code-guard/` (or
`$SHADETREE_AI_PLUGINS_HOME/code-guard/`):

- `config.json`: your user-level settings (optional).
- `state/sessions/`: the files edited in each session, read and cleared at the end of each turn.

Per-project settings live in `<project>/.claude/code-guard.json` and
`<project>/.claude/code-guard.local.json`.

The home survives uninstall; delete `~/.shadetree-ai-plugins/code-guard/` for a clean removal.

Limits: lizard is a tokenizer, not a full parser, so exotic syntax can be miscounted. Duplication
finds exact copies after whitespace normalization; renamed-variable copies are not detected yet.
Design: `docs/code-guard-design.md`.
