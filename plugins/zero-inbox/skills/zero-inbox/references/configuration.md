# Retention configuration

The policy lives in the plugin home, `${SHADETREE_AI_PLUGINS_HOME:-$HOME/.shadetree-ai-plugins}/zero-inbox/config.json`, under its top-level `accounts` key. Claude and Codex share this file, and scheduled workflows read it from the same place. Preserve any other top-level keys. Use the selected account's current `labels` as the retention policy.

## Legacy policy

Earlier versions kept the policy in `~/.config/inbox-zero/config.yaml`. If `config.json` has no `accounts` key and that YAML exists, convert it once: validate it with the rules below, write its `accounts` into `config.json` (see Save), then rename the YAML to `config.yaml.migrated`. Never delete it, and never convert when `config.json` already has `accounts`. Scan, doctor, and dry runs read the YAML in place and report that the next setup or apply run will migrate it.

## File shape

- `accounts` is a list of entries with `email`, a nonempty `labels` list, and an optional nonempty `provider` service identifier. Entries sharing an email address need distinct providers.
- Each label has a unique `label` with its exact mailbox marker name, `months` as a positive integer or explicit `null` for indefinite retention, a nonempty `description` explaining when to use it, and one or more `examples` with nonempty `subject` and `body`. Use synthetic examples when generating config.
- Configured retention names use `zb-retain-` plus a nonempty suffix of lowercase letters, digits, or hyphens. Treat every existing `zb-retain-` name as a retention marker, including retired names. The action marker is `zb-action-required`.

## Resolve an account

Reject malformed JSON (or legacy YAML), duplicate keys or accounts, and missing or invalid policy fields. Match the requested email case-insensitively and honor any provider from the caller or policy. Verify the address through read-only metadata on the connection that will perform the run. If several mailboxes or policies match, ask which to use interactively or report the ambiguity in a scheduled run. If process or cleanup lacks a valid matching policy, report the issue and point to `/zero-inbox setup`.

## Save

Create the `zero-inbox` home with owner-only access (`chmod 700`) if it is missing. Write JSON with two-space indentation to a temporary file in the same directory, then rename it over `config.json`, so a second host never reads a half-written file.
