---
name: firebase-user-analytics
description: >-
  Read-only analytics over Firebase Authentication users across several
  Firebase projects: how many users by email domain, by sign-in provider
  (password, Google, Apple, phone, anonymous), by last-login recency, and by
  account state, plus signups over time and CSV export. Uses this plugin's
  local MCP tools, the user's existing gcloud login, and a local SQLite cache
  that always reports how old it is. Never changes or deletes any account.
when_to_use: >-
  Trigger on "how many users do we have", "users by domain", "who signs up
  with Google vs email", "last login", "inactive users", "dormant accounts",
  "active in the last 30 days", "signups per week", "which companies use the
  app", "Firebase Auth users", "export users to CSV", or "compare auth across
  my Firebase projects". Not for editing, disabling or deleting users, and not
  for Firebase setup or security-rules questions (use the firebase-auth-basics
  skill for those).
---

# Firebase user analytics

The server fetches, caches and aggregates. You choose the question, read the
cache age, and explain the result. Everything is read-only against Firebase.

## First: check setup

Call `check_setup` (no network). It shows the plugin `home`, whether its
`config.json` exists and is valid, whether gcloud Application Default
Credentials exist, the registered projects, and each cache's age. If
`config.valid` is false, tell the user to fix or remove that file; the plugin
never overwrites it.

- No credentials: tell the user to run `gcloud auth application-default login`
  **in their own terminal** (the result's `setup_command`; offer the
  `! gcloud auth application-default login` form). Never ask for keys or tokens in chat; this plugin stores none.
- Then `check_setup_verify` (one small live request per project) names the
  signed-in account and says which projects it can read. On a failure, relay
  its `fix`: grant that account *Firebase Authentication Viewer* on the project.
- No projects registered: `discover_projects` lists what the account can see,
  then `configure_project(alias, project_id)` for the ones the user wants.
  Aliases are short and lowercase (`acme`, `ecg-sim`). The first registered
  project becomes the default.

More detail and troubleshooting: `references/setup.md`.

## The cache is the source of truth, and it has an age

Aggregates read a local SQLite cache, not Firebase. Every result carries
`cache.fetchedAt`, `cache.ageHours` and `cache.stale` (stale after 7 days).

- **Always tell the user how old the data is** when giving numbers.
- Nothing refreshes automatically. If a project has no cache, aggregates return
  an error telling you to run `refresh_users`. Refresh when the cache is missing,
  stale, or the user asks for current numbers (`refresh_users(project)` or
  `refresh=true` on an aggregate). `refresh_users("all")` does every project.
- A refresh replaces that project's users (deleted users disappear) and appends
  a counts-only snapshot. It is fast: thousands of users take a couple of seconds.

## Questions and tools

| The user asks | Tool |
|---|---|
| Which email domains / companies? | `users_by_domain` |
| Which sign-in methods? | `users_by_provider` |
| Who is active, dormant, never signed in? Signups over time? | `activity_summary` |
| Disabled, unverified, anonymous, MFA counts? | `account_state` |
| How has it changed since last time? | `history` (counts-only snapshots, newest first) |
| A list of actual users | `export_csv` (see below) |

Every aggregate takes `project` (alias, registered project ID, or omitted for the
default) and `filters`, all optional and combinable: `domain`, `provider`,
`active_within_days`, `inactive_for_days`, `never_signed_in`, `disabled`,
`email_verified`, `anonymous`, `mfa`, `phone`. Example: *acme.com users who
haven't logged in for 90 days* is `users_by_domain`-style counts with
`{"domain": "acme.com", "inactive_for_days": 90}`, or the same filters on
`export_csv` for the list.

Reading the results:

- **Provider counts**: `byFirstProvider` counts each user once; `byAnyLinkedProvider`
  counts a user under every provider they linked, so it sums to more than the total.
- **Recency**: `basis: "login"` (default) uses `lastLoginAt`, the last sign-in.
  `basis: "activity"` uses the later of that and `lastRefreshAt`, which also
  catches users whose session token is still being refreshed without a new
  sign-in. Say which basis you used. Users created by the client SDK count their
  signup as a first login, so "never" is mostly admin-imported accounts.
- **Domains** are the email domain only. `(no email)` is phone or anonymous users.
  Free-mail domains (gmail.com, hotmail.com...) are consumers, not companies;
  don't infer a customer from them.
- Compare projects by calling the same tool once per alias and tabulating.

## Individual users and PII

Aggregates return counts, not people. There is no find-a-user tool by design.
When the user needs actual rows, use `export_csv` with filters and columns: it
writes a new `0600` file under `~/.claude/plugins/data/firebase-user-analytics-shadetree-ai-plugins/state/exports/`
and returns only the path, row count and cache age. Tell the user where the file
is, and that it contains personal data. It never overwrites an existing file.

The cache never stores password hashes or salts, photo URLs, custom claims or MFA
details (only a has-MFA flag). Do not offer to fetch those.

## Limits

- Read-only. This plugin cannot disable, delete or edit users or claims; if asked,
  say so and point at the Firebase console or Admin SDK.
- Only the user's own gcloud account is used, so a project the account can't read
  fails with a grant hint rather than being skipped silently.
- A project over 500,000 users is cached partially and flagged in `warning`.
