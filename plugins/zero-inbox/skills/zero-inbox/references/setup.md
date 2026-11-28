# Setup

Keep the mailbox read-only throughout setup and doctor.

## Check the mailbox

1. Resolve the mailbox and check its policy in `config.json` (see [configuration rules](configuration.md)). Verify marker lookup and Inbox and Archive access using metadata or minimal listings. An empty mailbox can pass. Check advertised write capabilities and whether any missing markers can be created on apply.
2. For schedules, check config access in the scheduled runtime when accessible. Report unverified access.
3. In doctor mode, report process and cleanup readiness separately. Distinguish verified reads from advertised writes and stop before editing.

## Doctor

`/zero-inbox doctor` (alias `setup --doctor`) runs the mailbox checks above and changes nothing. It also reports:

- The config path, `<home>/config.json` (`~/.shadetree-ai-plugins/zero-inbox/config.json` unless `SHADETREE_AI_PLUGINS_HOME` moves the root).
- Whether that file exists, whether it parses, and whether `accounts` has an entry matching the resolved mailbox.
- Whether a legacy `~/.config/inbox-zero/config.yaml` is still waiting to be converted. Doctor reads it in place and never converts it.

## Gather the policy and save

1. Start with the account's configured labels. If `config.json` has no `accounts`, first convert a legacy `~/.config/inbox-zero/config.yaml` once as the [configuration rules](configuration.md) describe. If neither exists and a legacy `~/.config/inbox-zero/retention.json` has valid version 1 `mailboxes`, offer to migrate each `retention` list to `labels`. Preserve `label`, `months`, and `description`, convert plain-text examples to synthetic subject and body pairs, and retain the source JSON. For a new policy, start with the tiers in the [example policy](../assets/example-config.json), including `zb-retain-forever` with `months: null`. Offer to use the defaults or customize them.
2. Use the verified email and any provider needed to distinguish mailboxes. Ask only for missing policy decisions. Offer synthetic examples and match durations in proposed label names to their selected terms. Existing mailbox markers can supply exact names.
3. For edits, explain that changing a duration affects already labeled mail from its original received date. Renaming or removing a label makes the old marker ineligible for cleanup. To retain the original expiry, keep the old tier for its historical scope and give new mail a distinct label.
4. Reread the config before saving to catch concurrent edits. Preserve other accounts, flag malformed data for repair, and validate the proposed JSON. Save atomically as the configuration rules describe, then reread and verify the saved entry. Store policy and synthetic examples, keeping credentials, connector IDs, and private mail outside the config.

Report the verified account, saved config path, and any remaining blockers.
