# Trusted contacts

An explicit, user-maintained allow-list of handles (phone numbers/emails), stored
locally on the machine running the MCP server — never sent anywhere, never
committed to this repo.

## Storage

Persisted under the `trusted_contacts` key of
`~/.shadetree-ai-plugins/iphone/config.json` (via
`shadetree_ai_plugins_common.load_config("iphone", ...)`, written atomically), deliberately **outside** this plugin's own
install directory: Claude Desktop's plugin cache can be replaced wholesale on an
update, and a file living inside it would be lost along with it. The plugin
home survives plugin reinstalls/updates. `imessage_trusted_list`, `check_setup`,
`imessage_doctor`, and every read tool treat a missing file as an empty list —
nothing needs to exist beforehand; it's created automatically the first time
`imessage_trusted_add` runs. If `config.json` exists but isn't a valid JSON object,
`check_setup` reports `config.valid: false` and `imessage_trusted_add` /
`imessage_trusted_remove` refuse with an error naming the file instead of
overwriting it.

Set `SHADETREE_AI_PLUGINS_HOME` to move the root folder (tests point it at a temp
dir — see `tests/conftest.py` and `tests/test_server.py`). Before 0.3.0 the list
lived in `~/.shadetree-ai-plugins/iphone/trusted_contacts.json`; at server startup
it is converted into `config.json` once (only when the key is absent) and the old
file moved to `state/legacy/trusted_contacts.json.migrated` (or
`state/legacy/trusted_contacts.json` when it wasn't converted).

## Schema

```json
{
  "trusted_contacts": [
    { "handle": "+15551234567", "name": "Jane Doe", "note": "spouse" }
  ]
}
```

- `handle` (required) — a phone number or email exactly as it appears in `chat.db` or
  the AddressBook, e.g. from `contacts` or a message's `sender_handle`.
- `name`, `note` (optional) — for human readability only; not used for matching.

Handle matching (`is_trusted_handle` in `server.py`) is the same loose match used
elsewhere in this plugin: case-insensitive exact string, or last-10-digits for
phone numbers — so `+1 (555) 123-4567` and `+15551234567` match the same entry.

## What this does and doesn't do

`sender_trusted` is a field on every message a read tool returns (`true`/`false`
for messages from others, `null` for your own messages, matching the existing
`sender_handle`/`sender_name` convention). It's a **data signal only**. This
plugin's own behavior — what a read returns, what `imessage_send` requires before
it fires — does not change based on it. In particular, **trusted-sender status
never substitutes for the "no unconfirmed sends" rule** in SKILL.md: a message
from a trusted contact is not authorization to send anything without asking the
actual user.

## Onboarding

`imessage_doctor` reports `trusted_contact_count` and, when it's `0`, a warning
suggesting `imessage_trusted_suggest` — which ranks people the user has actually
exchanged messages with by message count (excluding anyone already trusted) so the
caller can ask the user "want to add any of these?" `imessage_trusted_suggest` only
surfaces candidates; it never adds anyone on its own.

## Why this lives in the base skill, not a higher-level one

Maintaining the allow-list (the file, the matching, the `sender_trusted` signal) is
data plumbing — the same category of work as contact-name resolution or chat-guid
resolution, which this skill already does. What actually varies, and what shouldn't
live here, is *policy*: deciding that a message from a trusted sender should trigger
an autonomous reply, run unattended, or skip a confirmation. That belongs in a
separate, higher-level skill built on top of this one's read/send primitives, so that
riskier autonomous-action logic (and any watch/routine loop that pairs with it — see
`platform-issues.md`'s "Watching for new messages") stays out of what is otherwise a
simple, auditable fetch-and-send tool.
