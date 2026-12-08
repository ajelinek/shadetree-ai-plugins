# Changelog

## 0.7.0 — 2026-12-07

- Fewer duplicate issues. Before opening an issue, capture now compares each item with every open issue by meaning (same request, deliverable, event, or person-and-topic), not only by source key, so a new thread or another source about tracked work updates the existing issue.
- A match never opens a new top-level issue. New information becomes a comment (with a status proposal when one fits). A small new action becomes a to-do in the issue's `<!-- gtd-todo -->` list, or a Plan step marked `small` on a project. A big one (several steps, waiting on someone, its own date, or more than about half an hour) becomes a sub-issue.
- Fewer low-value issues. Items already answered by the user are dropped. Soft asks, courtesy replies, low-stakes quick items, unclear items, and uncertain matches become a `track` proposal at Confirm instead of an issue; nothing is created until you approve it, and "no" drops it.
- New source keys on an existing issue are linked with a comment instead of a body edit. Capture may now append to-dos and Plan steps to a body (re-read first, inside markers, nothing else changed); existing Plan lines are still changed only in review.
- Plan steps can be marked `small`: tracked by their checkbox, with no step issue.
- The weekly review shows open to-dos and offers to merge open issues that look like the same work.

## 0.6.0 — 2026-12-01

- Projects get a full plan. A project issue now holds an **Outcome** and a **Plan** that lists every step the source evidences, each marked `doable now`, `waiting on <who>`, or `blocked on <what>`. Every doable step gets its own `next-action` sub-issue and every waiting step a `waiting` sub-issue, not just the first step, with no cap. Blocked steps stay in the Plan. Anything that would need a guess becomes an `identify` question instead of a step.
- Step issues are GitHub sub-issues (`gh issue create --parent`) and carry a derived key, `<project key>/step/<k>`, so re-running capture creates no duplicates and a run that crashed partway through a plan is finished by the next one.
- A new message on a project's source adds a `gtd-rev` comment with proposed steps and changes, and opens issues for new doable steps. No run except an interactive weekly review edits a project body.
- The weekly review flags stalled projects (no open next-action, in-progress, or waiting issue), offers to tick finished steps, promote unblocked ones, and add proposed steps, and applies what you approve as one edit inside the Plan's `<!-- gtd-plan -->` markers, re-read right before writing.
- Dry runs show each project's full body and every step issue it would create.
- Projects created before 0.6.0 have no Plan. Review still flags them when stalled, and leaves their bodies alone.

## 0.5.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/clear-head/` (was `~/.shadetree-ai-plugins/clear-head/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.4.1 — 2026-11-29

- Setup now settles the environment repo first: it proposes `<your GitHub login>/<env>-gtd`, asks you to confirm or change it, connects to an existing repo or creates a private one, and names the repo and its link in the setup report.
- README rewritten for people installing the plugin, with the repo requirement up front.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/clear-head/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- GitHub now holds most of the state. Each run rebuilds the key index from one `gh issue list`, and a sent reply is recorded as a `gtd-rev:` comment on its issue. The SQLite database, saved clarify intents, and the bundled `gtd-state` script are gone, and so is the need for `bash` and `sqlite3`.
- What GitHub can't hold is a few JSON documents under `state/<owner>-<repo>/` (checkpoints, open proposals, the run lock, and items handled with no issue), read and written only through the [storage](../storage) plugin's tools. Clear Head now needs no folder access granted in Desktop or Cowork. `plugin.json` declares `storage` as a dependency, so Claude Code installs it with clear-head.
- Done and superseded proposals are removed from `pending.json` instead of being kept; their outcome is already in GitHub or the source.
- A run that crashes before an item's issue exists clarifies that item again on the next run, as long as its source still lists it.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/clear-head-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/clear-head/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/clear-head/` (state/<owner>-<repo>/state.db and env.json). Earlier data is not moved; the plugin starts fresh.
- New `gtd-state envs` prints every environment with local state as JSON, with its full `owner/repo`. Each environment folder now records that in `env.json`, written atomically whenever it is missing; `envs` lists only folders that have it. The skill uses `envs` instead of a hard-coded state path to find environments.
- Doctor reports the state database in use (`gtd-state path`) and whether it existed.
- `GTD_LEASE_MINUTES` is documented as a test/debug override, not a user setting. The README's data section now follows the shared "Your data" shape.
- `gtd-state` expands a literal leading `~` in `SHADETREE_AI_PLUGINS_HOME` (bare `~` or `~/...`) to your home folder, as the other plugins do.
- `GTD_STATE_DIR` is removed. Set `SHADETREE_AI_PLUGINS_HOME` to move the whole plugin-home root (the evals use it to keep state in their outputs folder).

## 0.1.0 — 2026-11-25

- Packaged the GTD skill from `gtd-with-claude` as the skills-only `clear-head` plugin, with setup, doctor, capture, cleanup, weekly review, and engage modes, the bundled `gtd-state` script, environment templates, and evals.
