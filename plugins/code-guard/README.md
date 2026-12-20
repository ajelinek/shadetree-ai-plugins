# code-guard

Checks the code Claude writes as it writes it. When an edit makes a function too complex, too long or too hard to call, code-guard tells Claude right away so it can fix it in the same turn. At the end of the turn it flags code copied from elsewhere in the project and shows you what was flagged and what changed.

![The code-guard summary after Claude split a complex function](images/code-guard-turn.png)

## What it checks

| When | Check | What it flags |
|---|---|---|
| After every edit | **Complexity** (about 30 languages) | Cyclomatic complexity, function length, parameter count and file length. Nesting depth and cognitive complexity are available but off by default. |
| End of each turn | **Duplication** | Blocks of code copied between the files touched this turn and the rest of the project |

It reports only what the current work made worse, compared with the last commit, so an old messy file does not bury Claude in findings it did not cause.

## Install

In Claude Desktop: **Customize → Plugins → (+) → Add marketplace**, enter `ajelinek/shadetree-ai-plugins`, then install **code-guard**.

In Claude Code:

```
/plugin marketplace add ajelinek/shadetree-ai-plugins
/plugin install code-guard@shadetree-ai-plugins
```

In Codex (CLI or app, not the IDE extension):

```
codex plugin marketplace add ajelinek/shadetree-ai-plugins
```

Install **code-guard** from `/plugins`, start a new session, then open `/hooks` and trust code-guard's three hooks. Codex runs no plugin hook until you trust it, and asks again after each update. The checks, settings and data are the same as in Claude. Codex has no mods, so the end-of-turn summary is a line in the chat and there is no `/code-guard-stats` panel; ask for the stats instead.

**Requirements:** [`uv`](https://docs.astral.sh/uv/getting-started/installation/) on your `PATH`. If it is missing, code-guard says so when a session starts. Your project should be a git repository, since findings are measured against the last commit.

## What you see

At the end of each turn where code-guard reported something, you get a summary: how many findings were flagged, fixed, silenced or are still open, with each function's numbers before and after (`CCN 22 → 5`). In Claude Code with mods on, it is a colored row in the transcript (▼ better, ▲ worse, = same). In Claude Desktop, Cowork, or with mods off, it is a line in the chat. Either way it is shown to you only and is never sent to Claude.

"Silenced" means Claude added a `code-guard: ignore` comment instead of changing the code. Claude is told to do that only when you agree the code is acceptable as it is.

## What you can ask

- "Is code-guard set up?"
- "What has code-guard caught this week?"
- "Loosen the complexity limit to 20 for this repo."
- "Turn code-guard off for the `scripts` folder."
- "Make code-guard strict in this project."

In Claude Code, `/code-guard-stats` opens a stats panel beside the chat: totals, the share resolved, each check, recent fixes and the most-flagged files, for this project or all of them, over 7, 30 or 90 days. Nothing it shows goes into the conversation. `/code-guard-stats all 7` opens it on every project for the last 7 days.

## Settings

You never need to open a file. Ask Claude to change a setting and it edits only that key, in the right place:

- **Everywhere:** your user settings.
- **This repo, for the whole team:** `.claude/code-guard.json` in the project. Commit it.
- **This repo, just you:** `.claude/code-guard.local.json` in the project. Keep it out of git.

The main setting is the **level**:

| Level | What happens |
|---|---|
| `off` | Nothing is checked. |
| `info` | Warnings are only logged; errors are shown to Claude. |
| `warn` (default) | Warnings and errors are shown to Claude. |
| `strict` | Errors must be fixed before Claude can finish. |

Default limits (warn / error): complexity 10 / 15, function length 50 / 100 lines, parameters 5 / 8, file length 500 / 1000 lines, duplicates from 6 lines. Each can be changed per language or per folder. Generated code, `node_modules`, `dist`, `build`, `vendor`, `.venv`, minified files and migrations are skipped. Test files are checked like any other code unless you exclude them, or give them their own settings (such as a higher duplicate threshold, or no duplicate check) with a `paths` rule.

code-guard never blocks Claude because of its own failure. If something goes wrong inside the hook, it skips the check and Claude carries on.

## Privacy

Everything runs on your machine. code-guard reads the files Claude edits and the project around them, and sends nothing anywhere. Its findings reach Claude only as part of your session.

## Your data

Everything code-guard keeps is in `~/.ai-shared-state/code-guard/`:

- `config.json`: your user-wide settings, if you changed any
- `state/`: this week's open findings per session, and a history of findings flagged, fixed or silenced (project path, file, function and metrics) that the stats read; it trims itself to stay under 1 MB
- `logs/code-guard.log`: one line each time a hook skipped because of its own error

The only files code-guard writes in your project are the two settings files above, plus a findings log if you turn one on (off by default).

Uninstalling the plugin leaves the folder in place. Delete `~/.ai-shared-state/code-guard/` to remove your data.

## Limits

- Complexity is measured with a tokenizer, not a full parser, so unusual syntax can be miscounted.
- Duplication finds exact copies after whitespace is normalized. A copy with renamed variables is not caught yet.
