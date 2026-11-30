# Zero Inbox

Gets your inbox to zero and keeps it there. Claude reads your inbox, flags what needs you, holds onto mail that depends on an upcoming date, and archives the rest with a retention label that says how long to keep it. Later, it moves expired archive mail to recoverable trash.

It works through the email connector you already use in Claude.

## What you can ask

- `/zero-inbox setup` creates or edits your retention policy: which labels to use and how long each one keeps mail.
- `/zero-inbox doctor` checks that your mailbox, policy, and calendar are ready. It changes nothing.
- `/zero-inbox scan` reports mail with no retention label or more than one. It is read-only and works before setup.
- `/zero-inbox process` sorts your inbox (see below).
- `/zero-inbox cleanup` moves archive mail past its retention period to recoverable trash.

Add `--dry-run` to `process` or `cleanup`, or ask for a preview, to see what would change without touching your mailbox.

### What process does

- **Needs action:** labels it `zb-action-required` and leaves it in the inbox.
- **Waiting on an event or date** (an appointment, RSVP, deadline, or delivery): labels it `zb-action-event` and leaves it in the inbox. Once the date passes, the label comes off and the mail is archived, unless it still needs action.
- **Done:** archives it with the retention label that fits best. When several fit, it picks the longest.
- **Not sure:** leaves it alone and tells you why.

Standout deals are left in the inbox. Routine promotions are archived.

With a calendar connector, process also finds the matching event on your calendar and adds useful details from the email (address, parking, what to bring, confirmation numbers, a link to the email) to a `🤖 email-details` section at the end of the event description. It never creates, moves, or RSVPs to events.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `zero-inbox`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install zero-inbox@shadetree-ai-plugins`.

### Requirements

- The **`storage`** plugin from the same marketplace. Zero Inbox saves your policy through it. Claude Code installs it for you. In Claude Desktop, install it yourself. Storage needs [`uv`](https://docs.astral.sh/uv/getting-started/installation/) on your PATH.
- A **mail connector** for the mailbox you want to manage. Setup, doctor, scan, and dry runs need read access. Process needs a connector that can add labels and archive. Cleanup needs one that can move mail to recoverable trash. [Mailbox capabilities](skills/zero-inbox/references/mail-connectors.md)
- Optional: a **calendar connector** that can read and update event descriptions.

## Setup

Run `/zero-inbox setup`. Claude checks your mailbox, then offers a default set of retention labels you can use as is or change:

| Label | Keeps mail for | For |
|---|---|---|
| `zb-retain-1-month` | 1 month | Routine promotions and short-lived notices |
| `zb-retain-6-months` | 6 months | Finished appointments and travel |
| `zb-retain-1-year` | 1 year | Statements and account records |
| `zb-retain-3-years` | 3 years | Receipts and paid invoices |
| `zb-retain-5-years` | 5 years | Major purchases and warranties |
| `zb-retain-forever` | Forever | Permanent records, such as deeds and estate documents |

You can set up more than one mailbox. [Example policy](skills/zero-inbox/assets/example-config.json)

## Settings

Run `/zero-inbox setup` again to add, rename, or change a label. Two things to know:

- Changing a label's duration applies to mail already carrying it, counted from when each message arrived.
- Renaming or removing a label means mail with the old label is no longer cleaned up. To keep the old expiry, keep the old label and give new mail a new one.

To run process or cleanup on a schedule, name the email address in the scheduled request.

## Privacy

- Claude reads your mail through your own connector to decide what to do with it.
- Changes are limited to adding and removing labels, archiving, moving mail to recoverable trash, and editing the `email-details` section of calendar events. Cleanup never deletes mail permanently.
- Scan, doctor, and dry runs change nothing.
- The saved policy holds your email address, labels, and made-up examples. No passwords, connector details, or real mail.

## Your data

Everything the plugin keeps is in `~/.shadetree-ai-plugins/zero-inbox/`:

- `config.json`: your retention policy.

Uninstalling the plugin leaves this folder in place. Delete it to remove your policy. Labels already on your mail stay in your mailbox.
