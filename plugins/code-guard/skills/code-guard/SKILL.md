---
name: code-guard
description: Explains and configures the code-guard hook that reports complexity and duplicate-code findings on code Claude writes. Use when a message begins "code-guard:", when the user asks to tune, silence, tighten or turn off complexity or duplication checks, or asks how code-guard is configured or whether it is set up.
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
- **Fix it** by splitting by responsibility, using early returns, or extracting a shared helper.
  Do not fix by deleting behavior or adding blanket ignores.
- **Silence one finding** with `code-guard: ignore` in a comment on or just above the function or
  block, only when the user agrees it is acceptable.

## Configuring

Layers, later wins: plugin defaults, user
`${SHADETREE_AI_PLUGINS_HOME:-$HOME/.shadetree-ai-plugins}/code-guard/config.json`, project
`<project>/.claude/code-guard.json` (commit it), local `<project>/.claude/code-guard.local.json`
(gitignore it), env `CODE_GUARD_LEVEL`. All layers are JSON objects; maps merge, lists replace.
Older `.toml` files in those places are converted to `.json` once, automatically, and renamed to
`<name>.toml.migrated`.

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
- `languages.<lang>`: per-language override. `paths`: the first block whose `glob` matches wins.
- `actions` overrides the level preset per severity: `none` | `log` | `context` | `block`.
- `checks.complexity.nloc` is function length and `file_nloc` whole-file length, in non-comment
  lines; `nesting` and `cognitive` are off by default.
- `checks.duplication.compare_scope`: `project` | `touched`. `report.log_file`: a project-relative
  path such as `.claude/code-guard.log.md`; empty is off.

Levels map severity to action: `off` nothing; `info` warnings logged, errors told to Claude;
`warn` both told to Claude; `strict` errors block (Claude must address them).

Test files are checked with the same limits as source. Exclude them via `scope.exclude` if wanted.
Full key list with defaults: `../../src/shadetree_ai_plugins_code_guard/defaults.json`.

## Running the command

Both steps below run the hook's own package, the same way the hooks do. Run from the user's
project directory, with `<plugin>` being the folder two levels above this skill's directory (the
one holding `pyproject.toml`):

```sh
uv run --project <plugin> --locked --quiet python -m shadetree_ai_plugins_code_guard <command>
```

## Check setup

When reports never appear, a setting seems ignored, or the user asks whether code-guard is set
up, run `doctor`. It prints the plugin home, each config layer (`user`, `project`, `local`) as
`ok`, `missing` or `invalid` with its path, `CODE_GUARD_LEVEL` if set, the effective level, and
any config warnings. Exit 1 means a layer is invalid: show the user the problem; it is ignored
until fixed. If `uv` itself is missing, the SessionStart hook has already said how to install it.
`doctor` changes nothing except the one-time legacy conversion: a pre-0.2 `.toml` layer becomes
JSON (the old file is renamed to `<old>.migrated`), and a pre-0.2 `<home>/sessions/` moves to
`<home>/state/sessions/`.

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
