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

- `/zero-inbox:zero-inbox setup` creates or updates the mailbox policy. Add `--doctor` to check readiness with read-only access. [Example policy](skills/zero-inbox/assets/example-config.json)
- `/zero-inbox:zero-inbox scan` reports messages with missing or multiple retention labels. It can run before setup.
- `/zero-inbox:zero-inbox process` flags mail that needs action and archives mail with a matching retention label.
- `/zero-inbox:zero-inbox cleanup` moves expired archive mail to recoverable trash.

Add `--dry-run` to `process` or `cleanup` to preview changes.

## Data location

The retention policy is saved in `~/.shadetree-ai-plugins/zero-inbox/config.json` (set `SHADETREE_AI_PLUGINS_HOME` to move the root). Claude and Codex share it. A policy in the old `~/.config/inbox-zero/config.yaml` is converted on first use and the YAML is kept as `config.yaml.migrated`.

The home survives uninstall; delete `~/.shadetree-ai-plugins/zero-inbox/` for a clean removal.
