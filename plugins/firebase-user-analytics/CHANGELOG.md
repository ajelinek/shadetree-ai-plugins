# Changelog

## 0.5.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/firebase-user-analytics/` (was `~/.shadetree-ai-plugins/firebase-user-analytics/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.4.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/firebase-user-analytics/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- The users database moves to `db/users.sqlite3` (was `state/users.sqlite3`). Exports stay in `state/exports/`.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/firebase-user-analytics-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/firebase-user-analytics/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/firebase-user-analytics/` (config.json, state/, ...). Earlier data is not moved; the plugin starts fresh.
- `check_setup` reports the plugin `home` and whether `config.json` exists and is valid
  (replacing `configPath`). An invalid `config.json` is never overwritten: writes return
  an error naming the file.
- The terminal command in setup results is now under `setup_command` (was
  `login_command` / `loginCommand`).
- README has a "Your data" section; the home survives uninstall, so delete
  `~/.shadetree-ai-plugins/firebase-user-analytics/` for a clean removal.

## 0.1.1 — 2026-11-26

- Removed the `py` SessionStart hook entry. On macOS/Linux it failed to spawn and showed `SessionStart:startup hook failed ... Executable not found in $PATH: "py"` on every startup. The `uv` check now runs through `python3` only.

## 0.1.0 - 2026-11-22

- Initial release: read-only Firebase Auth user analytics over a local SQLite cache.
- Authentication through gcloud Application Default Credentials; no secret is stored.
- Project registry with aliases and discovery of the projects the account can see.
- Aggregates by email domain, sign-in provider, last-login recency (with signups over
  time) and account state, sharing one filter set; counts-only history snapshots.
- Cache age (`fetchedAt`, `ageHours`, `stale`) on every result; no automatic refresh.
- `export_csv` writes a new 0600 file and returns only its path and row count.
