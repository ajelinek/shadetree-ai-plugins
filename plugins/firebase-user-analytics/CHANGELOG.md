# Changelog

## 0.2.0 — 2026-11-27

- Data now follows the shared plugin-home layout under
  `~/.shadetree-ai-plugins/firebase-user-analytics/` (root movable with `SHADETREE_AI_PLUGINS_HOME`):
  - `cache.db` -> `cache/cache.db` (now opened in WAL mode with a busy timeout)
  - `exports/` -> `state/exports/`
  - `config.json` stays in place and is now written atomically.
- Existing files move once on first use; an existing target is never overwritten.
- README documents the data location; the home survives uninstall, so delete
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
