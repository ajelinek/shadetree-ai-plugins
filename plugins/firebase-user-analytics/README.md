# Firebase User Analytics

Answers questions about the users in your Firebase Authentication projects: who they are by email domain, how they sign in, how recently they were active, and how that changes over time. It only reads. It never changes or deletes an account.

## What you can ask

- "How many users do we have, by email domain?"
- "How many sign in with Google versus email and password?"
- "Who has not logged in for 90 days?"
- "Show signups per week."
- "How many accounts are disabled or unverified?"
- "Compare users across my Firebase projects."
- "Export the acme.com users who have been inactive for 90 days to CSV."

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `firebase-user-analytics`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install firebase-user-analytics@shadetree-ai-plugins`.

### Requirements

- [`uv`](https://docs.astral.sh/uv/getting-started/installation/) on your `PATH`. Claude warns you at the start of a session if it is missing.
- The Google Cloud CLI (`gcloud`), used once to sign in. The plugin uses that login, so there is no key to create or store.
- Your Google account needs the *Firebase Authentication Viewer* role (or Firebase Viewer, Editor or Owner) on each project.

## Setup

1. In your own terminal, run `gcloud auth application-default login`. This is a separate login from `gcloud auth login`.
2. Ask Claude to "check the Firebase user analytics setup". It confirms the login and which projects you can read, and tells you which grant is missing if one fails.
3. Ask Claude to find your projects and add the ones you want. Each gets a short name, such as `acme`. The first one becomes the default.

## Settings

Ask Claude to add a project, remove one, change the default, or list them.

## How fresh the numbers are

Answers come from a local copy of your users, and Claude always tells you how old it is. Nothing refreshes on its own. Ask for "fresh numbers" or "refresh the users" when you want current data. The copy is flagged as stale after 7 days.

Each refresh also saves a counts-only snapshot, so you can ask how things changed since last time.

## Privacy

- Read-only against Firebase.
- Your users are copied to your machine: uid, email, display name, sign-in providers, timestamps and account flags. Password hashes, photo URLs, custom claims and MFA details are never copied.
- Answers in the chat are counts. To see actual users, ask for a CSV export. Claude tells you where the file is and that it holds personal data.
- No key, token or password is stored by the plugin.

## Your data

Everything is kept in `~/.shadetree-ai-plugins/firebase-user-analytics/`:

- `config.json`: your project short names and the default project
- `db/users.sqlite3`: the local copy of your users and the snapshot history
- `state/exports/`: CSV exports, readable only by you

Removing a project deletes its copy and history. Uninstalling leaves the folder in place. Delete it to remove your data.

## Limits

- It cannot disable, delete or edit users. Use the Firebase console for that.
- Only your own Google login is used. A project it cannot read fails with a hint about the missing grant.
- A project with more than 500,000 users is copied only in part, and Claude tells you.
- If finding projects fails but everything else works, add the project by its ID instead.
