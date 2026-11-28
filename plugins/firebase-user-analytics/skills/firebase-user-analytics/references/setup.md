# Setup and troubleshooting

## How authentication works

The plugin reads **gcloud Application Default Credentials (ADC)**, the file written by
`gcloud auth application-default login`, usually
`~/.config/gcloud/application_default_credentials.json`. It refreshes access tokens
in memory using `google-auth`. It stores no key, token or password anywhere, and
needs neither the `gcloud` binary nor the Firebase CLI at run time.

`GOOGLE_APPLICATION_CREDENTIALS` (a service-account JSON path) and
`CLOUDSDK_CONFIG` are honoured, so a service account works too if you prefer it.

ADC is a separate login from `gcloud auth login`. Being logged into gcloud does not
by itself create ADC. If `check_setup` says no credentials were found, run
`gcloud auth application-default login` in your own terminal.

## Per-project access

The signed-in account needs read access to each project's Auth users: the
**Firebase Authentication Viewer** role (or Firebase Viewer, Editor, or Owner),
and the Identity Toolkit API enabled (it is for any project using Firebase Auth).

Requests send the target project as the quota project (`x-goog-user-project`), so user
credentials work without configuring a quota project. This was verified against 11
real projects.

## Errors

| Symptom | Meaning and fix |
|---|---|
| `setup_required: no gcloud Application Default Credentials` | Run `gcloud auth application-default login`. |
| `setup_required: ... rejected or expired` | The refresh token was revoked or expired (common after a password change or a reauth policy). Run the login command again. |
| `HTTP 403 ... permission` | The account lacks access to that project. Grant *Firebase Authentication Viewer*. `check_setup_verify` names the account. |
| `HTTP 403 ... has not been used / disabled` | Enable the Identity Toolkit API on that project. |
| `HTTP 404` | Wrong project ID, or Firebase Authentication isn't set up there. |
| `discover_projects` fails but refresh works | Discovery uses the Firebase Management API under the ADC's quota project; register projects by ID with `configure_project` instead. |

## Where things live

`~/.claude/plugins/data/firebase-user-analytics-shadetree-ai-plugins/` (mode 0700;
Claude's per-plugin data folder, `$CLAUDE_PLUGIN_DATA`). `check_setup`
reports this `home` and whether `config.json` exists and is valid:

- `config.json`: project aliases (not secret). An invalid file is never overwritten;
  configure/remove calls return an error naming it until you fix or remove it.
- `state/users.sqlite3`: SQLite database, mode 0600, holding the cached users (emails,
  uids, login times) **and** the counts-only history from every refresh
- `state/exports/`: CSV exports, mode 0600

`remove_project` drops one project's cached users and history. Deleting
`state/users.sqlite3` (with any `-wal`/`-shm` files next to it) drops all cached users
and all history; `refresh_users` rebuilds the users, not the history.
Older layouts (`cache/cache.db`, or `cache.db` and `exports/` at the top of the folder)
move into this layout once when the server starts. The folder survives uninstall;
delete it for a clean removal.
