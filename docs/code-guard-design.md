# code-guard — design (draft 2)

A hook plugin that checks the code Claude writes and tells Claude (or holds
the turn open) when it crosses configurable limits. **Complexity** is check #1
(measured with [lizard](https://github.com/terryyin/lizard)). **Duplication /
copy-paste detection** is check #2. Other checks can follow.

Replaces `docs/complexity-hook-design.md` (draft 1). Inspired by
`hook-complexity-monitor` (dev-gom marketplace), which estimates complexity
with per-language regexes; this plugin delegates measurement to real tools and
spends its effort on configuration, levels, and not being annoying.

## 0. Build status (2026-11-25)

v0.1 is built at `plugins/code-guard/` and **not installed or registered** in the marketplace.
24 tests pass; `claude plugin validate` passes; the hooks run from an isolated copy with
`uv run --locked` (about 0.26 s for a small file, 0.29 s for a 2,000-function file). The
unverified parts are the Claude Code hook JSON contract against a live session (§5.2) and a real
Desktop cache copy.

Where the build differs from this design:
- **Python package** is `shadetree_ai_plugins_code_guard` (repo naming rule), not `code_guard`.
- **Duplication engine:** own exact-match line-window hashing (no new dependency). Not lizard's
  `-Eduplicate` (returned 0% on identical 5-line files) and not jscpd. Renamed-variable copies are
  **not** detected. Severity is by block size (`error_lines`, default 30), not block count; the
  `warn_blocks`/`error_blocks` keys were dropped.
- **Stop output:** `context` findings at Stop become a user-visible `systemMessage` (a Stop hook can
  only reach Claude by blocking). Only `block` makes Claude continue, once per turn
  (`stop_hook_active` guard).
- **Delta mode for duplication** is file-level (a touched file), not hunk-level.
- **Repo rules:** the hook-backed shape is now documented in `CLAUDE.md` and
  `docs/plugin-authoring.md`.
- **Not done:** marketplace entry; CHANGELOG date; the per-path `"level": "off"` shortcut in `post_edit` only
  short-circuits when no `[[paths]]` exist.

## 1. Decisions (settled by grilling, 2026-11-25)

| # | Question | Decision |
|---|---|---|
| 1 | Scope | **General `code-guard` plugin**, complexity first, duplication second. Checks are modules with their own config section. (My recommendation was complexity-only; you chose the broader plugin.) |
| 2 | Duplication timing | **End of turn**, via a Stop hook, on the files touched that turn. |
| 3 | Plugin shape | **Python hook-backed** plugin (new shape, §4). Not a mod. A mod UI (e.g. a status-line readout) may come later as a separate plugin. |
| 4 | "Block" meaning | **Post-edit "must fix."** After an edit, Claude is told it must address the finding; the Stop hook can refuse to let the turn end while `error`-level findings remain. No pre-edit rejection in v1. |
| 5 | Runtime | `uv run --project ${CLAUDE_PLUGIN_ROOT} --locked`, same pattern as server-backed plugins. |
| 6 | Project config location | **`.claude/code-guard.json`** (your override of my repo-root suggestion; JSON since 0.2.0, was `.toml`). |
| 7 | Plugin name | `code-guard`. |
| 8 | Lizard risk | **Pin in `uv.lock`, upgrade deliberately** as a versioned release with fixtures re-run. Keep lizard behind a thin analyzer interface so the engine can be swapped without touching config or reporting. |
| 9 | Test files | **Included, same limits** as source (your override of my "looser limits" suggestion). A glob in `scope.exclude` skips them if wanted. No special test profile. |

## 2. Goals and non-goals

**Goals**
- Per-function cyclomatic complexity (CCN), length (NLOC), parameter count and
  nesting depth across the ~30 languages lizard supports, with no per-language
  code in this repo.
- Cross-file duplication detection on the files touched in a turn.
- Layered configuration, severity levels, and a separate enforcement mode per
  level, so a project can start advisory and tighten later.
- Per-edit checks fast enough to run on every edit (target: under 300 ms).
- Quiet by default: report only what the current work made worse.

**Non-goals (v1)**
- No MCP server, no dashboards, no whole-repo scans except the duplication
  comparison.
- No auto-fixing. The hook reports; Claude decides.
- No pre-edit rejection (decision 4).
- No custom metric engine. If the underlying tool can't measure it, we don't.

## 3. What the tools give us

### 3.1 Lizard (verified 2026-11-25, from PyPI)

| Need | Support |
|---|---|
| CCN per function | built in; `if`, `&&`, `?`, `for` each add 1 (checked on a TS and a Python sample) |
| Length, parameter count | built in (`nloc`, `length`, `parameter_count`) |
| Nesting depth | `-Ens` extension, reported as `NS` per function |
| Cognitive complexity | `-Ecognitive` extension (SonarSource definition) |
| Languages | cpp, java, csharp, javascript, typescript, tsx, vue, python, ruby, php, swift, scala, go, rust, kotlin, lua, dart, zig, perl, r, and more |
| Programmatic use | `lizard.analyze_file(path)` returns `function_list` |

Speed on this Mac with a 5-line file: about 120 ms with a warm venv, about
150 ms through `uv run --no-project --with lizard`. Mostly interpreter
startup. Re-measure on a 2,000-line file in the spike.

Limits: it's tokenizer-based, not a full parser, so exotic syntax (macros,
heavy metaprogramming) can mis-count. It analyzes whole files, so "what did
this edit change" needs a before/after comparison (§7.3).

### 3.2 Duplication candidates (not yet chosen)

| Tool | Notes |
|---|---|
| `lizard -Eduplicate` | Already in our dependency. **Unverified**: in a quick test, two identical 5-line files reported 0% duplicate, probably because of a minimum-token threshold. The spike must test it on realistic blocks. |
| `jscpd` | Token-based, many languages, JSON output. Node dependency, so the plugin would need `npx`/Node as well as `uv`. |
| Own token-window hash | Hash normalized token windows from lizard's tokenizer. No new dependency, but we own the algorithm and its false positives. |

**The spike picks one.** Preference order: lizard if it works, then own
token-window hashing, then jscpd (extra runtime requirement).

## 4. Plugin shape — needs a repo rule change

`CLAUDE.md` now defines three shapes: server-backed, skills-only, and mod
(TypeScript UI modules). A Python hook plugin with a PyPI dependency fits none
of them: skills-only forbids hooks and non-stdlib scripts, server-backed hooks
exist only for the `uv` check, and mods are TypeScript.

**Proposed fourth shape: hook-backed plugin.**

```
plugins/code-guard/
  .claude-plugin/plugin.json
  hooks/hooks.json                # SessionStart uv check, PostToolUse, Stop
  hooks/check_uv.py               # vendored, as in server-backed plugins
  pyproject.toml                  # deps: lizard (pinned via uv.lock)
  uv.lock                         # standalone, resolved with --locked
  src/shadetree_ai_plugins_code_guard/
    __main__.py                   # entry point: `python -m shadetree_ai_plugins_code_guard <event>`
    runner.py                     # stdin parsing, fail-open, output formatting
    commands.py                   # user commands: `doctor`, `set`
    config.py                     # layering, validation
    home.py                       # plugin home, atomic writes, crash log
    session.py                    # per-session touched-file state
    report.py                     # finding formatting and caps
    checks/
      base.py                     # Check interface (§6)
      complexity.py               # check #1 (lizard behind an analyzer interface)
      duplication.py              # check #2
    defaults.json                 # plugin defaults (packaged with the module)
  skills/code-guard/SKILL.md      # how to read reports; how to configure
  tests/
  README.md  CHANGELOG.md
```

Hook entries (the `uv` check hook already explains the `uv` requirement, so the
two-interpreter `python3`/`py` trick isn't needed here):

```json
{ "type": "command", "command": "uv",
  "args": ["run", "--project", "${CLAUDE_PLUGIN_ROOT}", "--locked", "--quiet",
           "python", "-m", "shadetree_ai_plugins_code_guard", "post-edit"] }
```

with `"stop"` as the argument for the Stop hook.

Rules to add to `CLAUDE.md` and `docs/plugin-authoring.md` when we adopt it:
1. A hook-backed plugin may depend on PyPI packages, needs `uv` on `PATH`,
   ships the `uv`-missing hook, and commits a standalone `uv.lock`.
2. It's a uv workspace member (has `pyproject.toml`), so it is **not** in the
   root `exclude` list.
3. Hook entry points must **fail open** (§5.3) and finish inside their declared
   timeout.
4. The runner/config/report modules are written so they can be vendored into
   `packages/common` if a second hook plugin appears.

**Still to verify in the spike:** `uv run --project ${CLAUDE_PLUGIN_ROOT}
--locked` works from Desktop's isolated plugin cache copy.

## 5. Hook behavior

### 5.1 Events

| Event | Matcher | Job |
|---|---|---|
| SessionStart | all | existing `uv`-missing check |
| PostToolUse | `Write\|Edit\|MultiEdit` | run per-edit checks (complexity) on the edited file; record the file in session state |
| Stop | all | run end-of-turn checks (duplication) on files touched this turn; optionally hold the turn open on `error` findings; clear the turn's touched-file list |

Checks declare which phase they run in (`phase = "edit"` or `"turn"`). A check
**may** declare both (e.g. complexity at edit time, plus a final re-check at
turn end). Making a check's phase user-configurable is deferred (§11).

### 5.2 Output contract

*To verify in the spike against current Claude Code docs; written from the
documented contract as I understand it.*

- **Inform:** exit 0 with JSON `hookSpecificOutput.additionalContext`
  (PostToolUse). Claude sees it on its next step.
- **Must fix (block):** `{"decision": "block", "reason": "..."}` (or exit 2
  with the reason on stderr). On PostToolUse the edit has already happened, so
  this means "address this before continuing." On Stop it keeps Claude working.
  **Loop guard:** honor the `stop_hook_active` flag so the Stop hook can't hold
  the turn open forever (at most one forced retry per turn, configurable).
- **Silent:** exit 0, no output. Optionally append to the log.

### 5.3 Fail open

Lizard missing, bad config, unreadable or binary file, or a crash must never
block Claude. Catch everything, print one `code-guard: skipped (...)` line on
stderr, append the same line to `<home>/logs/code-guard.log` (kept under
256 KB by dropping its oldest half), and exit 0. Config problems (unknown keys,
an invalid layer, the one-time TOML conversion note) are not failures: each hook
run that loads the config shows them as a user-visible `systemMessage`, next to
any findings, at PostToolUse and at Stop. Findings may block; the tool failing
may not.

### 5.4 Session state

PostToolUse records each touched file as its own small file,
`<home>/state/sessions/<session_id>/<sha1 of path>.json`, written atomically
(`<home>` is `${SHADETREE_AI_PLUGINS_HOME:-~/.shadetree-ai-plugins}/code-guard`),
not inside the plugin directory (which is wiped on update). Records are
append-only, so parallel hooks never read-modify-write a shared file. Stop
reads the session's records, runs the turn checks, and deletes them. Session
folders untouched for a week are pruned at Stop.

## 6. Check interface

```python
class Check(Protocol):
    name: str                       # config section key: "complexity", "duplication"
    phase: Literal["edit", "turn"]
    def run(self, files: list[Path], cfg: CheckConfig, ctx: Context) -> list[Finding]: ...

@dataclass
class Finding:
    check: str; path: Path; line: int; symbol: str | None
    severity: Literal["warn", "error"]; message: str; hint: str | None
```

The runner owns config loading, scope filtering, delta filtering, severity →
action mapping, capping, and formatting. A check only measures and returns
findings. Adding a check means one module and one config section.

## 7. Configuration

### 7.1 Layers (later wins; maps merge, lists replace)

1. Plugin defaults: `defaults.json` (inside the package).
2. User: `<home>/config.json`, where `<home>` is
   `${SHADETREE_AI_PLUGINS_HOME:-~/.shadetree-ai-plugins}/code-guard`.
3. Project: **`<project root>/.claude/code-guard.json`** (committed).
4. Project-local: `<project root>/.claude/code-guard.local.json` (gitignored).
5. Environment: `CODE_GUARD_LEVEL=off|info|warn|strict` for one-off overrides.

Project root is `cwd` from the hook payload, walking up to the nearest `.git`.
JSON, per the repo-wide storage pattern (CLAUDE.md). Pre-0.2 `.toml` layers are
converted to JSON once (only when the `.json` target is absent) and the old file
is renamed to `<old>.migrated`; a legacy `<home>/sessions/` dir moves to
`<home>/state/sessions/`.

Two user commands back the skill, run from the project directory with the
same `uv run --project <plugin> --locked` invocation as the hooks:

- `doctor` prints the home, each layer (`user`, `project`, `local`) as `ok`,
  `missing` or `invalid` with its path, `CODE_GUARD_LEVEL` if set, the
  effective level and any config warnings; exit 1 when a layer is invalid.
  Its only writes are the one-time legacy conversions above (a `.toml` layer
  to JSON, the old file renamed to `<old>.migrated`; the old sessions dir).
- `set <user|project|local> <dotted.key> <json-value>` changes one key, keeps
  the rest, and writes atomically. It writes nothing when the value is not
  JSON, the key is unknown, `level` is not one of the four, or the existing
  file is invalid.

### 7.2 Schema (defaults shown)

Every layer is a JSON object. This is `defaults.json`, which is the source of
truth; a layer only needs the keys it changes.

```json
{
  "level": "warn",
  "scope": {
    "include": ["**/*"],
    "exclude": ["**/node_modules/**", "**/dist/**", "**/build/**", "**/vendor/**",
                "**/.venv/**", "**/*.min.*", "**/*.generated.*", "**/migrations/**"],
    "max_file_kb": 512,
    "languages": []
  },
  "checks": {
    "complexity": {
      "enabled": true,
      "ccn":       { "enabled": true,  "warn": 10,  "error": 15 },
      "nloc":      { "enabled": true,  "warn": 50,  "error": 100 },
      "params":    { "enabled": true,  "warn": 5,   "error": 8 },
      "nesting":   { "enabled": false, "warn": 4,   "error": 6 },
      "cognitive": { "enabled": false, "warn": 15,  "error": 25 },
      "file_nloc": { "enabled": true,  "warn": 500, "error": 1000 }
    },
    "duplication": {
      "enabled": true,
      "min_lines": 6,
      "min_tokens": 60,
      "error_lines": 30,
      "ignore_same_file": false,
      "compare_scope": "project",
      "max_project_files": 3000
    }
  },
  "report": {
    "only_changed": true,
    "max_findings": 5,
    "include_hint": true,
    "log_file": ""
  }
}
```

What the keys mean (JSON has no comments, so they live here):

- `level`: `off` | `info` | `warn` | `strict`, the enforcement preset (§8.2).
- `scope.include` / `scope.exclude`: globs. A layer's list **replaces** the one
  below it, so copy the defaults you want to keep. Test files are checked with
  the same limits as source; to skip them, add `"**/*.test.*"`,
  `"**/test_*.py"` and `"**/tests/**"` to `exclude`.
- `scope.max_file_kb`: larger files are skipped. `scope.languages`: empty means
  every language lizard knows.
- `checks.complexity.*`: `warn`/`error` thresholds per metric. `nloc` is
  function length and `file_nloc` whole-file length, in non-comment lines.
  `nesting` (lizard `-Ens`) and `cognitive` (lizard `-Ecognitive`) are off by
  default.
- `checks.duplication.min_lines` / `min_tokens`: the smallest duplicated block
  reported. A block of `error_lines` or more is an `error`, smaller ones `warn`.
  `ignore_same_file: true` skips duplicates within one file. `compare_scope`:
  `project` compares touched files against the whole project (up to
  `max_project_files`), `touched` only among files touched this turn.
- `report.only_changed`: delta mode (§8.3). `max_findings`: cap per report.
  `include_hint`: add a fix suggestion. `log_file`: a project-relative path such
  as `".claude/code-guard.log.md"`; empty is off.

Optional keys with no default:

```json
{
  "languages": {
    "python": { "checks": { "complexity": { "ccn": { "warn": 8 } } } }
  },
  "paths": [
    { "glob": "scripts/**", "level": "info" },
    { "glob": "src/core/**", "level": "strict",
      "checks": { "complexity": { "ccn": { "error": 12 } } } }
  ],
  "actions": { "warn": "context", "error": "block" }
}
```

- `languages.<lang>`: overrides any check key for that language.
- `paths`: the first block whose `glob` matches wins.
- `actions`: overrides the `level` preset per severity (§8.2).

### 7.3 Config rules
- Every key has a default, so an empty file is valid. Unknown keys produce one
  warning line and are skipped; they never cause a failure.
- Thresholds are `warn`/`error` pairs.
- **Inline escape hatch:** `code-guard: ignore` in a comment on or directly
  above a function (or duplicated block's first line) silences it. Lizard has
  no native suppression, so the hook scans the two lines above `start_line`.
- Config problems never block an edit (§5.3).

## 8. Levels

"Levels" means two separate things, kept separate on purpose.

### 8.1 Severity
Each metric has `warn` and `error` thresholds. A finding's severity is `warn`
or `error`.

### 8.2 Enforcement
`level` is a preset mapping severity to an action:

| `level` | `warn` finding | `error` finding | Use |
|---|---|---|---|
| `off` | nothing | nothing | disabled for this scope |
| `info` | log only | tell Claude | trying it out; legacy repos |
| `warn` (default) | tell Claude | tell Claude, ask for a fix | normal use |
| `strict` | tell Claude, ask for a fix | **must fix** (block; Stop holds the turn open) | new code kept clean |

An explicit `actions` object overrides the preset. Each value is `none`,
`log`, `context` or `block`:

```json
{ "actions": { "warn": "context", "error": "block" } }
```

### 8.3 Delta mode (`"only_changed": true`)
Reporting every old gnarly function each time Claude touches a file trains
everyone to ignore the hook. By default:

- **Complexity:** analyze the file now and its `git show HEAD:<path>` version.
  Report a function only if it's new, or a metric got worse and now crosses a
  threshold. Without git, or for untracked files, treat everything as new.
- **Duplication:** report a duplicated block only if at least one side is in
  code touched this turn (changed hunks, or the whole file when untracked).

Extra lizard run for the "before" version needs measuring (budget: under
100 ms).

### 8.4 Example report to Claude

```
code-guard: 2 findings in src/billing/invoice.ts
  ERROR  complexity  buildInvoice (line 41)  CCN 18 (limit 15), 97 NLOC (warn 50)
  WARN   complexity  applyDiscount (line 130)  5 params (warn 5)
Consider splitting by responsibility or using early returns. Silence a function
with `// code-guard: ignore`.
```

```
code-guard (end of turn): 1 duplicated block
  WARN   duplication  src/api/users.ts:22-48 matches src/api/teams.ts:15-41 (27 lines)
Consider extracting a shared helper.
```

Keep reports to about 10 lines. Long hook output eats the context it is trying
to protect.

## 9. Testing

- Unit: config merging, glob matching, severity → action mapping, delta logic,
  ignore markers, state file handling. Pure functions.
- Integration: fixture files for Python, TS, Go, Java run through the real
  entry points with canned stdin JSON; assert exit code and JSON for both
  `post-edit` and `stop`.
- Fail-open: bad or non-object JSON, unconvertible legacy TOML, lizard missing, unreadable/binary/huge files.
- Duplication fixtures: exact copy, renamed-variable copy, small shared
  boilerplate (should not fire), copy across languages (should not fire).
- Timing guard: fail above about 500 ms for a post-edit run on a 2,000-line
  fixture.
- Repo checks: `ruff`, `pytest`, `claude plugin validate`.

## 10. Rollout

1. **Spike (half a day):** (a) confirm the hook JSON contract, including Stop
   and the `stop_hook_active` loop guard; (b) confirm `uv run --locked` works
   from the Desktop plugin cache; (c) time lizard on a large file; (d) decide
   the duplication engine (§3.2).
2. **v0.1:** complexity (CCN, NLOC, params), level presets, layered config,
   delta mode, ignore marker, session state. Python and TS fixtures.
3. **v0.2:** duplication check at Stop, nesting and cognitive metrics,
   per-path overrides, `[actions]`, log file.
4. **Later:** per-check phase override, pre-edit mode, status-line mod,
   additional checks (secrets, lint-on-edit) if they earn their place.

## 11. Remaining open items

1. **Duplication engine** (§3.2): decided by the spike, not by preference.
2. **Stop-hook loop limit:** how many forced retries per turn before giving up
   (draft: 1)?
3. **Per-check phase override:** deferred; revisit once both checks exist.
4. **Repo rule changes** (§4): CLAUDE.md and `docs/plugin-authoring.md` edits
   happen when the spike confirms the shape works.
