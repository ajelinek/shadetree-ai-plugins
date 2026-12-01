# Changelog

## 0.6.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/zero-inbox/` (was `~/.shadetree-ai-plugins/zero-inbox/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.5.2 — 2026-11-29

- The section `process` adds to calendar events is now named `🤖 email-details`. Events updated by earlier versions keep their old section; new details go in the new one.
- README rewritten for people installing the plugin.

## 0.5.1 — 2026-11-28

- A message can carry both `zb-action-event` and `zb-action-required` when it depends on a date and also needs a separate action, such as a payment, form, or reply. When the date passes or the calendar entry is updated, only `zb-action-event` is removed. The message stays in the Inbox until the action is done.

## 0.5.0 — 2026-11-28

- `process` reads in two passes: a quick pass on sender, subject, and preview, then the full thread for anything still uncertain. Mail is never left untouched on metadata alone, and the report gives a reason for each message left untouched.
- `process` weighs thread state and age. A thread is likely done if the user's own reply is last or it has been quiet for weeks. It needs action if someone else's question is last and unanswered.
- New `zb-action-event` marker, used instead of `zb-action-required`, for mail waiting on a future event or date: invitations, appointments, reservations, deadlines, deliveries, and schedule changes. The mail stays in the Inbox until the date passes. Then `process` removes the marker and archives it with a retention label.
- With a calendar connector, `process` finds the matching event and adds the email's useful details to a `🤖 jelly-bot-details` section of its description. Once that is done, the email is archived. It never changes the event's time, place, or attendees, and never creates, deletes, or RSVPs to events. A dry run shows the lines it would add.
- `cleanup` skips mail carrying `zb-action-event`, as it does `zb-action-required`.
- `doctor` reports whether a calendar connector can read and update events.

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/zero-inbox/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- The retention policy is read and saved through the new `storage` plugin's tools instead of file edits, so Claude needs no access to the folder. `plugin.json` declares `storage` as a dependency, so Claude Code installs it with zero-inbox.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/zero-inbox-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/zero-inbox/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/zero-inbox/` (config.json, top-level `accounts` key), shared by Claude and Codex; `SHADETREE_AI_PLUGINS_HOME` moves the root. Earlier data is not moved; the plugin starts fresh.
- Saves are atomic (temp file plus rename) and the home is owner-only.
- Removed the caller-supplied config path; the plugin home is the only location.
- `assets/example-config.yaml` is now `assets/example-config.json`.
- README: "Your data" section in the shared shape, and slash commands in the short `/zero-inbox <mode>` form.
- Doctor is its own mode, `/zero-inbox doctor` (`setup --doctor` remains an alias). It reports the `config.json` path, whether it exists and parses with a matching `accounts` entry.

## 0.1.0 — 2026-11-25

- Packaged the Zero Inbox skill from `gtd-with-claude` as a skills-only plugin, with setup, doctor, scan, process, cleanup, and the example retention policy.
