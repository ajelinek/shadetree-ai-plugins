# Changelog

## 0.2.0 — 2026-11-27

- Data now follows the shared plugin-home layout under
  `~/.shadetree-ai-plugins/firebase-user-analytics/` (root movable with `SHADETREE_AI_PLUGINS_HOME`):
  - `cache.db` -> `state/users.sqlite3` (cached users and refresh history together;
    now opened in WAL mode with a busy timeout)
  - `exports/` -> `state/exports/`
  - `config.json` stays in place and is now written atomically.
- Existing files (including a `cache/cache.db` from a pre-release build, with any
  `-wal`/`-shm` files) move once when the server starts; an existing target is never
  overwritten.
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
