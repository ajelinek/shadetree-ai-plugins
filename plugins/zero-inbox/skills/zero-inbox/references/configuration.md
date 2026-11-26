# Retention configuration

Use `~/.config/inbox-zero/config.yaml` unless the caller supplies an absolute path. Store it where both scheduled workflows can read it. Use the selected account's current `labels` as the retention policy.

## File shape

- `accounts` is a list of entries with `email`, a nonempty `labels` list, and an optional nonempty `provider` service identifier. Entries sharing an email address need distinct providers.
- Each label has a unique `label` with its exact mailbox marker name, `months` as a positive integer or explicit `null` for indefinite retention, a nonempty `description` explaining when to use it, and one or more `examples` with nonempty `subject` and `body`. Use synthetic examples when generating config.
- Configured retention names use `zb-retain-` plus a nonempty suffix of lowercase letters, digits, or hyphens. Treat every existing `zb-retain-` name as a retention marker, including retired names. The action marker is `zb-action-required`.

## Resolve an account

Reject malformed YAML, duplicate keys or accounts, and missing or invalid policy fields. Match the requested email case-insensitively and honor any provider from the caller or policy. Verify the address through read-only metadata on the connection that will perform the run. If several mailboxes or policies match, ask which to use interactively or report the ambiguity in a scheduled run. If process or cleanup lacks a valid matching policy, report the issue and point to `/zero-inbox setup`.
