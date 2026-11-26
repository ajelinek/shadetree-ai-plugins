---
name: code-guard
description: Explains and configures the code-guard hook that reports complexity and duplicate-code findings on code Claude writes. Use when a message begins "code-guard:", when the user asks to tune, silence, tighten or turn off complexity or duplication checks, or asks how code-guard is configured.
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

Layers, later wins: plugin defaults, `~/.shadetree-ai-plugins/code-guard/config.toml`,
`<project>/.claude/code-guard.toml` (commit it), `<project>/.claude/code-guard.local.toml`
(gitignore it), env `CODE_GUARD_LEVEL`.

```toml
level = "warn"                    # off | info | warn | strict

[scope]
exclude = ["**/generated/**", "**/*.test.*"]   # replaces the default list; keep the defaults you want

[checks.complexity.ccn]
warn = 10
error = 15

[checks.duplication]
min_lines = 8

[languages.python.checks.complexity.ccn]       # per-language override
warn = 8

[[paths]]                                      # first matching block wins
glob = "scripts/**"
level = "info"

[actions]                                      # overrides the level preset: none | log | context | block
error = "block"
```

Levels map severity to action: `off` nothing; `info` warnings logged, errors told to Claude;
`warn` both told to Claude; `strict` errors block (Claude must address them).

Test files are checked with the same limits as source. Exclude them via `scope.exclude` if wanted.
Full key list: `src/shadetree_ai_plugins_code_guard/defaults.toml`.
