# Changelog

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
