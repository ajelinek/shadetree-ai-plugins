# Setup and doctor

Keep every source read-only throughout setup and doctor. Doctor changes nothing at all. It reports and stops.

## Setup

1. **Environment and repo.** Ask the environment name, such as home or work. Then settle the repo's full name before anything else:
   1. Read the signed-in account with `gh api user --jq .login`. If `gh` is missing or signed out, stop and tell the user to install it and run `gh auth login` in their own terminal.
   2. Propose `<login>/<env>-gtd`, and ask the user to confirm it or give another `owner/name`, such as an organization they belong to or a repo they already use.
   3. If the repo exists, connect to it. Otherwise create it with `gh repo create <owner>/<name> --private`. Refuse a public repo, because `contacts.yml` holds contact details.
   4. Create the labels in [repo](repo.md#labels), and say the repo's full name and URL back to the user.
2. **Discover adapters.** Never assume an adapter is missing without checking.
   1. List the installed skills and connector tools in this runtime.
   2. Match each to the [source templates](../templates/sources/). Prefer an installed skill for the source, then a connector, then a CLI.
   3. Probe each match read-only. Confirm the account, the scope, and that one page lists. Confirm the read tools don't change read state, and that a delegated skill writes nothing outside temp files.
   4. Mark a source action available only when the adapter exposes a tool for it and the granted permissions allow writes. Otherwise list it as unavailable.
   5. A missing upstream hint, such as a mailbox with no `zb-action-required` label, is not an error. GTD evaluates that source on its own.
3. **Choose sources.** Show what was found and ask what to track. For each choice, copy its template into the repo's `sources/` folder with a name such as `gmail-personal.md`, and fill in the adapter, account, scope, evaluation rules, and verified actions. The GitHub source covers other repos and mentions, never the environment repo itself.
4. **Initial scan window.** Ask once how far back the first scan should look, default 1 month. Record it per source: `since` for queue scopes, `initial_window` for checkpoint scopes.
5. **Context.** Create `context/focus.md`, `context/roles.md`, and `context/contacts.yml` from the user's answers. Keep them short. Offer to fill contacts from the people who appear most in the sources, and let the user set priorities.
6. **Save.** Write `gtd.yml` from [the template](../templates/gtd.yml), commit, and push. Re-read the files to verify.
7. **Schedule.** Offer a local scheduled task on the Mac, such as `/clear-head capture --scheduled` every two hours. GTD runs only on the Mac that holds the local state documents. Scheduled runs need the connectors and, for iMessage, Full Disk Access with no one present. Report this as unverified until a scheduled run succeeds.
8. **Report.** End with the three [report sections](#report-sections). Setup also names the environment repo (`owner/name` and URL) and says whether scheduling was set up or declined.

## Report sections

Setup and doctor end with three separate sections, each line naming the source and what was checked:

- **Verified:** what a probe actually ran, such as a read that listed one page for the recorded account and scope.
- **Advertised but unverified:** what is exposed and permitted but was not run. Every write action belongs here, because setup and doctor never write to a source. So does scheduling until a scheduled run succeeds.
- **Missing:** what the source needs but doesn't have, such as a calendar with no writer, with the fix for each.

## Doctor

Check, without changing anything:

- The repo exists, is private, and has every label.
- `gtd.yml` parses and every listed source file exists and has the fields `type`, `adapter`, `scope`, and `actions`.
- Each adapter still answers a read-only probe for the recorded account and scope.
- Each listed action is still exposed by the adapter.
- The storage plugin's `storage_*` tools answer. If they are missing, report it under Missing with the fix: install the storage plugin.
- Whether this environment already has local state: `state/<env>/env.json` exists, as [state](state.md) describes. Doctor only reads, so it creates nothing when it is missing.
- The lock is free or held by a live run, from its [status](state.md#run-lock).

Report in the three [report sections](#report-sections).

## Widening the window

"Scan the last 3 months of the inbox" widens the window. Update `since` or `initial_window` in the source file with approval, and clarify only the newly covered items.
