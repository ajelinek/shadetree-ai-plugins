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

`~/.shadetree-ai-plugins/firebase-user-analytics/` (mode 0700; set
`SHADETREE_AI_PLUGINS_HOME` to move the `~/.shadetree-ai-plugins` root):

- `config.json`: project aliases (not secret)
- `cache/cache.db`: SQLite cache, mode 0600, contains user emails, uids and login times
- `state/exports/`: CSV exports, mode 0600

Delete `cache/cache.db` to drop all cached users; `remove_project` drops one project's rows.
Files from before 0.2.0 (`cache.db` and `exports/` at the top of the folder) move into
this layout on first use. The folder survives uninstall; delete it for a clean removal.
