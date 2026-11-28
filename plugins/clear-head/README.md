# clear-head

Clear Head runs the Getting Things Done method across every source you configure (email, Teams, meetings, iMessage, GitHub, calendar). It clarifies what each item means for you and keeps the result as GitHub issues in a private environment repo. Sources are read, never changed, until you approve a specific proposal. Clear Head is a skills-only plugin that uses your existing connectors, skills, and CLIs.

## Prerequisites

- The GitHub CLI (`gh`), signed in, with access to create a private repo for your environment.
- `bash` and `sqlite3` on `PATH` for the bundled local-state script. Both ship with macOS.
- A connector, skill, or CLI for each source you want GTD to read. Setup matches each source to what you already have installed.

## Install

In Claude Desktop, open **Customize → Plugins → (+) → Add marketplace**, enter `ajelinek/shadetree-ai-plugins`, then install `clear-head`. In Claude Code, use this command.

```text
/plugin install clear-head --marketplace ajelinek/shadetree-ai-plugins
```

## Use

- `/clear-head setup` builds the environment repo's `gtd.yml`, source files, and context. `/clear-head doctor` checks them.
- `/clear-head capture` reads your sources, clarifies new items, and organizes them as issues, then asks you to confirm source actions. Add `--scheduled` for an unattended run that stops after organize.
- `/clear-head cleanup` shows archive-eligible mail and other pending proposals for you to confirm.
- `/clear-head review` runs the weekly review.
- `/clear-head engage` shows the `next-action` queue fitted to today's calendar.

Add `--dry-run` to preview a run without any GitHub, state, or source writes. Clear Head pairs with [zero-inbox](../zero-inbox), which owns mailbox retention labels.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/clear-head/` (set
`SHADETREE_AI_PLUGINS_HOME` to move the root), shared by Claude and Codex:

- `config.json` — not used. Settings live in the environment repo's `gtd.yml`, and your issues stay in that repo too.
- `state/` — one `<owner>-<repo>/` folder per environment, holding `state.db` (checkpoints, the run lock, and pending proposals) and `env.json` (the environment's full `owner/repo`, which `gtd-state envs` lists).

Uninstalling the plugin keeps this folder. For a clean removal, delete
`~/.shadetree-ai-plugins/clear-head/`.

State from 0.1.0 is moved from `~/.local/state/gtd/` on first use; an environment folder that already exists in the new location is never overwritten.

Design notes: [design](../../docs/clear-head-design.md) and [architecture](../../docs/clear-head-architecture.md).
