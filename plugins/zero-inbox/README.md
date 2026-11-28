# zero-inbox

Flag mail that needs action, archive mail under your retention policy, and move expired archive mail to recoverable trash. Zero Inbox is a skills-only plugin that works with your existing email connector.

## Prerequisites

Connect the mailbox you want to manage. Scans and previews use read access. Applying changes requires a connector that can label, archive, or move mail to recoverable trash, depending on the workflow. [Mailbox capabilities](skills/zero-inbox/references/mail-connectors.md)

## Install

In Claude Desktop, open **Customize → Plugins → (+) → Add marketplace**, enter `ajelinek/shadetree-ai-plugins`, then install `zero-inbox`. In Claude Code, use this command.

```text
/plugin install zero-inbox --marketplace ajelinek/shadetree-ai-plugins
```

## Use

- `/zero-inbox setup` creates or updates the mailbox policy. [Example policy](skills/zero-inbox/assets/example-config.json)
- `/zero-inbox doctor` checks readiness with read-only access (`/zero-inbox setup --doctor` still works).
- `/zero-inbox scan` reports messages with missing or multiple retention labels. It can run before setup.
- `/zero-inbox process` flags mail that needs action and archives mail with a matching retention label.
- `/zero-inbox cleanup` moves expired archive mail to recoverable trash.

Add `--dry-run` to `process` or `cleanup` to preview changes.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/zero-inbox/` (set
`SHADETREE_AI_PLUGINS_HOME` to move the root), shared by Claude and Codex:

- `config.json` — the retention policy (`accounts`). Nothing is kept in `state/`, `cache/`, or `logs/`.

A policy in the old `~/.config/inbox-zero/config.yaml` is converted the first time setup, process, or cleanup runs for real; scan, doctor, and dry runs only read it. The YAML is kept as `config.yaml.migrated`.

Uninstalling the plugin keeps this folder. For a clean removal, delete
`~/.shadetree-ai-plugins/zero-inbox/`.
