# Changelog

## 0.6.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/iphone/` (was `~/.shadetree-ai-plugins/iphone/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.5.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 0.5.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/iphone/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 0.4.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/iphone-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/iphone/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.3.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/iphone/` (config.json, logs/).
  Earlier data is not moved; the plugin starts fresh.
- Removed the `SHADETREE_AI_PLUGINS_IPHONE_TRUSTED_CONTACTS_PATH` override; use
  `SHADETREE_AI_PLUGINS_HOME` instead.
- `imessage_trusted_list` now reports `config.json` as its `path`.
- New `check_setup` tool, the first call in a session: reports the plugin home,
  whether `config.json` exists and is valid, and the trusted-contact count, and
  points to `imessage_doctor` / `calls_doctor` for database access.
- An invalid `config.json` is never overwritten: `imessage_trusted_add` /
  `imessage_trusted_remove` refuse with an error naming the file.
- `pyproject.toml` version now matches the plugin version.
- The home survives uninstall; the README says what to delete for a clean removal.

## 0.2.3 — 2026-11-26

- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.

## 0.2.2 — 2026-11-19

- Added the ShadeTree IT icon (`.claude-plugin/icon.png`).

## 0.2.1 -- 2026-11-19

- Move the bridge app from `bin/` to `bridge/Shadetree iPhone Bridge.app`.
  claude.ai-hosted marketplaces reject plugins with a top-level `bin/`, so
  0.2.0 never reached users. Same behavior as 0.2.0 otherwise.

## 0.2.0 -- 2026-11-19

- Fix Full Disk Access never working in Claude Desktop. Desktop starts MCP
  servers through a helper that makes the server's first binary (`uv`) the
  process macOS checks, so FDA on Claude.app was ignored. `.mcp.json` now
  launches a bundled launcher, `bridge/Shadetree iPhone Bridge.app`, which always
  makes itself the process macOS checks. Grant Full Disk Access to it once.
- Add `iphone_setup`: opens System Settings at Full Disk Access and shows the
  bridge in Finder to drag in.
- `imessage_doctor` / `calls_doctor` now report `*_access` (`readable`,
  `denied`, `missing`, `error`) and `full_disk_access` (the binary macOS
  checks and what to grant), instead of a bare "unable to open database file".
- The Automation prompt for `imessage_send` now names Shadetree iPhone Bridge.

## 0.1.2 -- 2026-11-01

- Bundle shared helpers and the startup hook as real files rather than
  checkout-relative symlinks. Git marketplace installs that copy only this
  plugin no longer lose `shadetree_ai_plugins_common` or `check_uv.py`.

## 0.1.1 -- 2026-10-21

- `imessage_send`: fix sends failing with "Can't get chat id ... (-1728)" when
  a 1:1 chat exists in `chat.db` but not among Messages.app's loaded chats
  (deleted in the app, or not synced to this Mac). The send now falls back to
  the chat's handle as a participant.
- The fallback follows the chat's own service (`RCS` -> RCS, then SMS;
  `SMS` -> SMS; `iMessage` -> iMessage, then SMS). Messages.app accepts an
  iMessage send to a non-iMessage number and only fails at delivery, so
  iMessage is never tried for an RCS/SMS chat.

## 0.1.0

Initial release.
