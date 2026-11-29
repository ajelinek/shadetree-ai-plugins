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

At the end of each turn in which it reported something, code-guard tells you what happened:
`code-guard this turn: 2 flagged, 1 fixed, 1 silenced, 1 still open`, with each fix's metrics
before and after (`CCN 19, params 8 → CCN 7, params 3`). In Claude Code with mods on, this is a
colored row in the transcript, each metric marked ▼ (better), ▲ (worse) or = (same), or a one-line
toast where no row can be placed; elsewhere (Claude Desktop, Cowork, mods off) it is a line in the
chat. Either way it is shown to you only and never sent to Claude. `report.turn_summary` picks
`toast` (the default: the mod's row), `chat` or `off`.

Type `/code-guard-stats` (`/code-guard-stats all 7` for every project, last 7 days) to open the
stats panel beside the chat: totals, the share resolved, each check, recent fixes and the
most-flagged files, with buttons for this project or all projects and 7, 30 or 90 days. Nothing
it shows goes into the conversation. Ask Claude what code-guard has caught instead when you want
Claude to work with the numbers: it runs `stats` for the last 30 days.

Ask Claude whether code-guard is set up and it runs the `doctor` command, which prints the home,
each config layer as ok, missing or invalid, and the effective level. Ask it to change a setting
and it runs `set`, which edits one key in the right layer and keeps the rest.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/code-guard/`, the folder every
ShadeTree plugin shares, so the [storage](../storage) plugin's `storage_*` tools can read it too
(`doctor` prints the path; `SHADETREE_AI_PLUGINS_HOME` moves the root):

- `config.json` — your user-wide settings (optional); the skill changes them for you
- `state/` — `sessions/`: the files edited in each session (cleared at the end of each turn),
  the findings still open and this turn's outcomes, all pruned after a week; `events.jsonl`:
  one line per finding flagged, fixed or silenced, with the project path, file, function and
  metrics, read by `stats` (kept under 1 MB by dropping the oldest half); `toast/`: one small
  file per session that hands the end-of-turn summary to the toast, pruned after a week
- `logs/` — `code-guard.log`: one line each time a hook skips because of its own error (kept
  under 256 KB)

Per-project settings live in `<project>/.claude/code-guard.json` (commit it) and
`<project>/.claude/code-guard.local.json` (just you). If you set `report.log_file`, findings are
also appended to that project-relative file; it is off by default and, apart from the settings
files above, the only file code-guard writes outside the home.

Uninstalling the plugin leaves the folder in place; delete
`~/.shadetree-ai-plugins/code-guard/` to remove your data.

Limits: lizard is a tokenizer, not a full parser, so exotic syntax can be miscounted. Duplication
finds exact copies after whitespace normalization; renamed-variable copies are not detected yet.
Design: `docs/code-guard-design.md`.
