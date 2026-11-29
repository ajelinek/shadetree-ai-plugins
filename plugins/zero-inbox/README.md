# zero-inbox

Flag mail that needs action, archive mail under your retention policy, and move expired archive mail to recoverable trash. Zero Inbox is a skills-only plugin that works with your existing email connector.

## Prerequisites

Install the `storage` plugin from the same marketplace. Zero Inbox keeps its retention policy through storage's tools, so Claude needs no access to the folder itself. storage needs `uv` on `PATH`.

Connect the mailbox you want to manage. Scans and previews use read access. With a calendar connector, `process` also finds the matching event on your calendar and adds the email's details to a `🤖 jelly-bot-details` section of its description. It never creates, reschedules, or RSVPs to events. Applying changes requires a connector that can label, archive, or move mail to recoverable trash, depending on the workflow. [Mailbox capabilities](skills/zero-inbox/references/mail-connectors.md)

## Install

In Claude Desktop, open **Customize → Plugins → (+) → Add marketplace**, enter `ajelinek/shadetree-ai-plugins`, then install `zero-inbox`. In Claude Code, use this command.

```text
/plugin install zero-inbox --marketplace ajelinek/shadetree-ai-plugins
```

## Use

- `/zero-inbox setup` creates or updates the mailbox policy. [Example policy](skills/zero-inbox/assets/example-config.json)
- `/zero-inbox doctor` checks readiness with read-only access (`/zero-inbox setup --doctor` still works).
- `/zero-inbox scan` reports messages with missing or multiple retention labels. It can run before setup.
- `/zero-inbox process` flags mail that needs action, marks mail waiting on an event or date with `zb-action-event`, and archives mail with a matching retention label.
- `/zero-inbox cleanup` moves expired archive mail to recoverable trash.

Add `--dry-run` to `process` or `cleanup` to preview changes.

## Your data

Everything this plugin keeps is in its folder under the ShadeTree root,
`~/.shadetree-ai-plugins/zero-inbox/`:

- `config.json` — the retention policy (`accounts`), read and written through the `storage` plugin. Nothing is kept in `state/`, `cache/`, or `logs/`.

The folder stays when you uninstall the plugin; delete it to remove your data.
