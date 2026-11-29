---
name: storage
description: Read and write a ShadeTree plugin's saved data (its config.json, state documents, JSON-lines logs, and SQLite databases) through the storage_* MCP tools instead of touching files. Use whenever a ShadeTree plugin skill needs to load or save its settings, policies, checkpoints, history or other state, or when the user asks what a ShadeTree plugin has stored or wants a setting changed.
---

# ShadeTree storage

Every ShadeTree plugin keeps its data in `~/.shadetree-ai-plugins/<plugin>/`. Reach it only
through the `storage_*` tools. Don't use Read, Write, Edit or Bash on that folder: the tools
need no folder access granted, and they keep concurrent sessions from overwriting each other.

## The home

| Path | Holds | Tools |
|---|---|---|
| `config.json` | Settings and structured config (one JSON object, a top-level key per area) | `storage_get`, `storage_patch`, `storage_put` |
| `state/…​.json` | Documents the plugin keeps: profiles, checkpoints, a lease | `storage_get`, `storage_put`, `storage_patch`, `storage_delete` |
| `state/…​.jsonl`, `logs/…​.jsonl` | Append-only history, one JSON record per line | `storage_append`, `storage_get` (`tail`) |
| `cache/` | Anything safe to delete and rebuild | same as `state/` |
| `db/` | SQLite databases a plugin's own server writes | `storage_list` (`prefix: "db/"`), `storage_query` (read-only) |

`plugin` is always the plugin's own kebab-case name (`zero-inbox`, not the skill's name if it
differs). A missing document reads as `exists: false`. Apply your own defaults then; don't
write them back unless the user changes something.

## Changing data safely

Several sessions can run the same plugin at once.

- **A few settings:** `storage_patch` with only the keys that change. A key set to `null` is
  removed. Other keys are kept.
- **Replace a whole document you just read:** `storage_put` with `if_rev` set to the `rev`
  from that read. On `conflict: true`, merge your change into the returned `data`, then retry
  with the returned `rev`. Never retry without `if_rev` to force a write.
- **Create only if missing (a lock, a claim, a first-run marker):** `if_rev: "absent"`. A
  conflict means someone else holds it. Read it to see who and until when.
- **Add to history:** `storage_append` to a `.jsonl` file. It needs no rev.

## Databases

`storage_query` runs one read-only statement and returns at most 1000 rows (`limit`). Find
the tables with `SELECT name, sql FROM sqlite_master`, then query with `?` placeholders and
`params`. Writes, `ATTACH` and multiple statements are refused. Only the plugin's own server
writes its database.

## Never

- Store secrets (API keys, tokens, passwords). They belong in the OS keychain, set up by the
  plugin's own setup command.
- Write another plugin's data unless the user asks for that plugin.
