# storage

One local broker for every ShadeTree plugin's saved data. Skills read and write their config
and state through MCP tools, so Claude never touches the files itself, and no folder access
has to be granted in Claude Desktop or Cowork.

Each plugin's data lives in its own folder under one root, `~/.shadetree-ai-plugins/<plugin>/`:

```
~/.shadetree-ai-plugins/<plugin>/
  config.json        settings and structured config
  state/             what the plugin accumulates: .json documents, .jsonl logs
  cache/             safe to delete and rebuild
  logs/
  db/                SQLite databases written by the plugin's own server
```

## Tools

| Tool | Does |
|---|---|
| `storage_get` | Read a `.json` document, or the last records of a `.jsonl` log, with its `rev` |
| `storage_put` | Replace a `.json` document atomically |
| `storage_patch` | Merge top-level keys into a `.json` object (`null` removes a key) |
| `storage_append` | Add one record to a `.jsonl` log |
| `storage_delete` | Delete a document |
| `storage_list` | List a plugin's files, newest first, including `db/` databases |
| `storage_query` | One read-only SQL statement against a `db/` database |

Writes take `if_rev`. Omit it to write unconditionally, pass `"absent"` to only create, or
pass the `rev` from a read to only replace that version. A mismatch returns
`conflict: true` with the current data instead of writing. Every write holds a per-plugin
lock, so this check works across sessions (Code, Desktop, Cowork) running at once.

Limits: a document or record is at most 1 MB. A `.jsonl` read returns up to 1,000 records,
and a query returns up to 1,000 rows and stops after 5 seconds. `storage_query` refuses
writes, `ATTACH` and multiple statements.

This is a local stdio server. It runs in Claude Code, Claude Desktop and Cowork on this
machine. It is not reachable from claude.ai on the web or mobile.

## Prerequisites

The machine needs `uv` installed and on `PATH`
(https://docs.astral.sh/uv/getting-started/installation/).

## Install

In Claude Desktop: **Customize → Plugins → (+) → Add marketplace**, enter
`ajelinek/shadetree-ai-plugins`, then install `storage` from the list. (Equivalent commands
also work in a chat window: `/plugin marketplace add ajelinek/shadetree-ai-plugins` then
`/plugin install storage@shadetree-ai-plugins`.) Install it alongside
any ShadeTree plugin whose skill uses the `storage_*` tools (zero-inbox, clear-head).

## Your data

This plugin keeps nothing of its own. It reads and writes the other plugins' folders under
`~/.shadetree-ai-plugins/`, plus a `.storage.lock` file in each one it writes. The folders
stay when you uninstall a plugin; delete one to remove that plugin's data.

## Development

```bash
uv run pytest plugins/storage/tests
claude plugin validate ./plugins/storage
```
