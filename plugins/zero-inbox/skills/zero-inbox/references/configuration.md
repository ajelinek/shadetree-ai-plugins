# Retention configuration

The policy lives in the plugin home, `~/.shadetree-ai-plugins/zero-inbox/config.json`, under its top-level `accounts` key. Reach it only through the storage plugin's tools, never with file or shell tools: read it with `storage_get` (`plugin: "zero-inbox"`, `path: "config.json"`). Scheduled workflows read it the same way. If the `storage_*` tools are missing, stop and tell the user to install the `storage` plugin from the same marketplace. Preserve any other top-level keys. Use the selected account's current `labels` as the retention policy.

## File shape

- `accounts` is a list of entries with `email`, a nonempty `labels` list, and an optional nonempty `provider` service identifier. Entries sharing an email address need distinct providers.
- Each label has a unique `label` with its exact mailbox marker name, `months` as a positive integer or explicit `null` for indefinite retention, a nonempty `description` explaining when to use it, and one or more `examples` with nonempty `subject` and `body`. Use synthetic examples when generating config.
- Configured retention names use `zb-retain-` plus a nonempty suffix of lowercase letters, digits, or hyphens. Treat every existing `zb-retain-` name as a retention marker, including retired names. The action marker is `zb-action-required`. The event marker is `zb-action-event`, for mail waiting on an event or date. Neither is a retention marker.

## Resolve an account

Reject malformed JSON, duplicate keys or accounts, and missing or invalid policy fields. Match the requested email case-insensitively and honor any provider from the caller or policy. Verify the address through read-only metadata on the connection that will perform the run. If several mailboxes or policies match, ask which to use interactively or report the ambiguity in a scheduled run. If process or cleanup lacks a valid matching policy, report the issue and point to `/zero-inbox setup`.

## Save

Save with `storage_patch` (`plugin: "zero-inbox"`, `path: "config.json"`, `changes: {"accounts": [...]}`), passing `if_rev` set to the `rev` from the read the change is based on. The patch replaces only `accounts` and keeps every other top-level key. On `conflict: true`, apply the change to the returned `data` and retry with its `rev`. The broker creates the home, writes atomically, and keeps a second session from overwriting the change.
