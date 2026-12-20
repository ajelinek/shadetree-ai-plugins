---
name: code-guard
description: Explains and configures the code-guard hook that reports complexity and duplicate-code findings on code Claude writes. Use when a message begins "code-guard:", when the user asks to tune, silence, tighten or turn off complexity or duplication checks, asks how code-guard is configured or whether it is set up, or asks whether code-guard is working, what it has caught, or what Claude fixed because of it.
---

# code-guard

Hooks run automatically; this skill is for reading their reports and changing their config.

## Reading a report

```
code-guard: 2 findings in src/billing/invoice.ts
  ERROR  complexity  buildInvoice (line 41)  CCN 18 (limit 15), NLOC 97 (limit 50)
  WARN   complexity  applyDiscount (line 130)  params 5 (limit 5)
```

- **After an edit (PostToolUse):** complexity, function length, parameter count (and optionally
  nesting/cognitive) for the file just written. Only functions this edit made worse are reported.
- **End of turn (Stop):** duplicate blocks between files touched this turn and the rest of the
  project. At Stop, findings shown at `context` are a notice to the user; only `block` makes
  Claude keep working (at most once per turn).
- **End-of-turn summary**, shown to the user:
  `code-guard this turn: 2 flagged, 1 fixed, 1 silenced, 1 still open`, then one line per fix
  with the metrics at the first report and now (`CCN 19, params 8 → CCN 7, params 3`, or
  `→ removed` when the function is gone). `silenced` means a `code-guard: ignore` comment was
  added, not a fix; its before → after still shows any metrics the rewrite improved. It says a fix happened after a report, not that the report caused it.
- **Fix it** by splitting by responsibility, using early returns, or extracting a shared helper.
  Do not fix by deleting behavior or adding blanket ignores.
- **Silence one finding** with `code-guard: ignore` in a comment on or just above the function or
  block, only when the user agrees it is acceptable.

## Configuring

Layers, later wins: plugin defaults, user
`~/.ai-shared-state/code-guard/config.json` (`doctor` prints it), project
`<project>/.claude/code-guard.json` (commit it), local `<project>/.claude/code-guard.local.json`
(gitignore it), env `CODE_GUARD_LEVEL`. All layers are JSON objects; maps merge, lists replace.

```json
{
  "level": "warn",
  "scope": { "exclude": ["**/generated/**", "**/*.test.*"] },
  "checks": {
    "complexity": { "ccn": { "warn": 10, "error": 15 } },
    "duplication": { "min_lines": 8 }
  },
  "languages": { "python": { "checks": { "complexity": { "ccn": { "warn": 8 } } } } },
  "paths": [{ "glob": "scripts/**", "level": "info" }],
  "actions": { "error": "block" }
}
```

- `level`: `off` | `info` | `warn` | `strict`.
- `scope.exclude` replaces the default list; keep the defaults you want.
- `languages.<lang>`: per-language override. `paths`: the first block whose `glob` matches wins
  (one `glob` per block).
- `actions` overrides the level preset per severity: `none` | `log` | `context` | `block`.
- `checks.complexity.nloc` is function length and `file_nloc` whole-file length, in non-comment
  lines; `nesting` and `cognitive` are off by default.
- `checks.duplication.compare_scope`: `project` | `touched`. `report.log_file`: a project-relative
  path such as `.claude/code-guard.log.md`; empty is off. `report.turn_summary`: `toast` (default:
  a colored transcript row where code-guard's mod runs, else a chat line), `chat` (always a chat line) or `off`
  (history for `stats` is still kept). Either way the summary is for the user and never reaches
  you.

Levels map severity to action: `off` nothing; `info` warnings logged, errors told to Claude;
`warn` both told to Claude; `strict` errors block (Claude must address them).

Test files are checked with the same limits as source. A `paths` rule gives matching files
their own settings; any check key works in one, duplication's included. Three common choices for
tests:

```json
"paths": [
  { "glob": "**/*.test.*", "level": "off" },
  { "glob": "tests/**", "checks": { "duplication": { "enabled": false } } },
  { "glob": "**/*.spec.*", "checks": { "duplication": { "min_lines": 20, "error_lines": 60 },
                                       "complexity": { "nloc": { "warn": 100, "error": 200 } } } }
]
```

`level: off` skips every check for the file; `duplication.enabled: false` skips only that one and
also leaves the file out of what other files are compared against; thresholds raise or lower
the limits. A duplicate is judged by the settings of the touched file it is reported in, so a
source file copying a test file still uses the source limits. `compare_scope` and
`max_project_files` are per run and only read at the top level. Set the list in one command
(`set project paths '<json list>'`); it replaces the whole list. `scope.exclude` also skips files,
for every check.
Full key list with defaults: `../../src/shadetree_ai_plugins_code_guard/defaults.json`.

## Running the command

The steps below run the hook's own package, the same way the hooks do; it finds code-guard's
home itself. `<plugin-root>` is the absolute path of the folder two levels above this
SKILL.md (the one holding `pyproject.toml`). Run it from the user's project directory, exactly
as written:

```sh
uv run --project "<plugin-root>" --quiet python -P -m shadetree_ai_plugins_code_guard <command>
```

## Check setup

When reports never appear, a setting seems ignored, or the user asks whether code-guard is set
up, run `doctor`. It prints the plugin home, each config layer (`user`, `project`, `local`) as
`ok`, `missing` or `invalid` with its path, `CODE_GUARD_LEVEL` if set, the effective level, and
any config warnings. Exit 1 means a layer is invalid: show the user the problem; it is ignored
until fixed. If `uv` is missing or the dependencies failed to install, the SessionStart hook has already said so, with uv's error and how to fix it.
`doctor` changes no settings or data.

## Showing what it caught

When the user asks whether code-guard is doing anything, what it has caught, or what was fixed
because of it, run `stats` (last 30 days in this project), `stats --days 7`, or `stats --all`
(every project). It prints totals (flagged, fixed, silenced, unresolved), the same per check,
the most recent fixes with before → after metrics, the most-flagged files, and the history
file's path. Relay the numbers plainly; "fixed" means the finding went away after it was
reported. `stats` changes nothing. When the user only wants to look at the numbers, tell them
`/code-guard-stats` opens a stats panel beside the chat (Claude Code) that keeps them out of
the conversation.

## Changing a setting

The user asks in plain words ("loosen the complexity limit", "turn code-guard off for this
repo"); they never need to open a file. Change it for them:

1. **Pick the layer.** `user` for "everywhere", `project` for a rule the team should share,
   `local` for "just me in this repo". Ask only when it is unclear.
2. **Run `set <layer> <dotted.key> <json-value>`**, for example
   `set project checks.complexity.ccn.error 20` or `set local level '"info"'` (strings are JSON,
   so quote them). It changes only that key, keeps every other one, writes atomically, and
   refuses (writing nothing) when the value is not JSON, the key is unknown, the level is not
   one of the four, or the existing file is invalid. Lists replace: to add to `scope.exclude`,
   pass the existing (or default) entries plus the new one.
3. **For a new `local` file**, check that `.gitignore` covers `.claude/code-guard.local.json` and
   offer to add it.
4. **Confirm** with the line `set` prints: key, old value, new value and file path. The next edit
   picks it up; no restart is needed.

`CODE_GUARD_LEVEL` in the environment overrides every file, so mention it (or run `doctor`) if
the user's change seems not to take effect.
