# firebase-user-analytics

Read-only analytics over **Firebase Authentication** users across several Firebase
projects. Ask how many users there are by email domain, sign-in provider, last-login
recency and account state, see signups over time, or export a filtered list to CSV.

It reuses your existing **gcloud login** (Application Default Credentials), so there is
no key to create or store. Users are cached in a local SQLite database that always
reports how old it is; nothing refreshes unless you ask.

## Install

Claude Desktop: Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`,
then install **firebase-user-analytics**. Requires [`uv`](https://docs.astral.sh/uv/) on `PATH`.

## First use

1. In your own terminal: `gcloud auth application-default login`
2. Ask Claude to check the Firebase user analytics setup, then to discover and register
   your projects. The signed-in account needs *Firebase Authentication Viewer* on each.

## Tools

| Tool | Purpose |
|---|---|
| `check_setup`, `check_setup_verify` | Home, config, ADC, project and cache status (offline), and a live access probe |
| `discover_projects`, `configure_project`, `remove_project`, `list_projects` | Project registry with aliases |
| `refresh_users` | Re-pull a project (or `all`) into the cache |
| `users_by_domain`, `users_by_provider`, `activity_summary`, `account_state` | Server-side aggregates with shared filters |
| `history` | Counts-only snapshots from each refresh |
| `export_csv` | Filtered users to a new 0600 CSV; returns path and count, not rows |

## Privacy

- Read-only against Firebase; cannot modify or delete accounts.
- The cache holds uid, email, display name, providers, timestamps and flags. It never
  holds password hashes or salts, photo URLs, custom claims or MFA details.
- Aggregate tools return counts, not user rows.
- CSV exports neutralise spreadsheet formula injection in user-controlled cells.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/firebase-user-analytics/` (set
`SHADETREE_AI_PLUGINS_HOME` to move the root), shared by Claude and Codex:

- `config.json` — project aliases and the default project
- `state/` — `users.sqlite3` (cached users plus the counts-only history from each refresh;
  deleting it drops both) and `exports/` (CSV exports, mode 0600)

Uninstalling the plugin keeps this folder. For a clean removal, delete
`~/.shadetree-ai-plugins/firebase-user-analytics/`.

See `skills/firebase-user-analytics/references/setup.md` for troubleshooting.
