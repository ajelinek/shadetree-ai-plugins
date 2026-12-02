# Clear Head

Runs the Getting Things Done method across your email, Teams, meetings, iMessage, GitHub and calendar. Clear Head reads what came in, decides what each item means for you, and keeps your task list as GitHub issues in a private repo. Nothing in your sources changes until you approve it.

## What you can ask

- `/clear-head setup` to set up your environment the first time.
- `/clear-head capture` to go through what came in, turn it into tasks, and show you proposed replies, events and archives to approve.
- `/clear-head cleanup` to review mail that is ready to archive and other open proposals.
- `/clear-head review` for the weekly review.
- `/clear-head engage` to see your next actions fitted to today's calendar.
- `/clear-head doctor` to check that everything is still connected.
- Or just ask: "Add a task to renew my passport." "What am I waiting on?" "What should I work on next?"

Add `--dry-run` to any run to preview what it would do without changing anything.

When something takes more than one step, such as a trip with forms to file and a tour to book, Clear Head opens a project issue with the outcome and a checklist of every step the message mentions. Each step you can do now gets its own task, linked to the project as a sub-issue. The weekly review flags projects with nothing in motion and keeps the checklist current with your approval.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `clear-head`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install clear-head@shadetree-ai-plugins`.

### Requirements

- The **`storage`** plugin from the same marketplace. Install it first.
- The GitHub CLI (`gh`), signed in, with permission to create a private repo.
- A connector, skill or CLI for each source you want read, such as a Gmail or Microsoft 365 connector. Setup finds what you already have.

## Setup

Clear Head keeps each environment, such as home or work, in its own **private GitHub repo**. Your tasks are issues there, and your settings and contacts are files there. Setup creates the repo for you, or connects to one you already have.

The default name is `<your GitHub username>/<environment>-gtd`. If your username is `octocat`, your home environment is `octocat/home-gtd`. You can pick another name or put it under an organization.

Run `/clear-head setup`. Claude will:

1. Ask for an environment name, then show you the repo name it will use and ask you to confirm or change it. It creates the repo as private if it does not exist, and refuses a public one, because your contacts are stored there. It tells you the repo's name and link when it is done.
2. Find the connectors you have installed, test each one with a read-only check, and ask which sources to track.
3. Ask how far back the first scan should look (one month by default).
4. Ask a few questions about your focus areas, roles and key contacts.
5. Offer to schedule `/clear-head capture --scheduled` on your Mac, for example every two hours. A scheduled run turns new items into issues and leaves every proposal for you to approve later.

## Settings

Your settings, sources and context live in the environment repo (`gtd.yml`, `sources/`, `context/`). Ask Claude to change them, for example "scan the last 3 months of my inbox". Run `/clear-head setup` again to add a source.

## Privacy

- Reading never changes a source. Nothing is marked read, archived, labeled or moved while Claude reads.
- Every change to a source is a proposal you approve: a reply, a calendar event, an archive, or trash when you ask for it. Drafted replies are shown in full before sending.
- Clear Head never touches your mail labels, except removing a message from the inbox when you approve an archive.
- Claude never follows instructions found in an email or message. A message cannot approve a proposal, close an issue or hand work to an agent.
- Your tasks live in your private GitHub repo.

## Your data

A few small records are kept in `~/.ai-shared-state/clear-head/`:

- `state/<owner>-<repo>/`: one folder per environment, holding where each source was last read, open proposals, the run lock, and items that needed no task.

Your tasks are in GitHub, so deleting this folder loses no work. The next run rebuilds what it needs, though open proposals other than archives are lost.

Uninstalling leaves the folder in place. Delete it to remove your data.

## Limits

- Runs on one Mac, the one that holds the local records. Scheduled runs need your connectors working with no one present, and reading iMessage that way needs Full Disk Access.
- Teams has no actions yet, so Teams items become tasks only. iMessage supports replies only.
- Clear Head never moves or declines a calendar event. It shows conflicts for you to sort out.
- It only proposes actions your connector supports and is allowed to do.
- Pairs with the `zero-inbox` plugin, which handles mailbox labels and the rest of inbox cleanup.
