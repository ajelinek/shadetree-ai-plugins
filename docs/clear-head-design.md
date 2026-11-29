# Standalone GTD skill

One skill pulls from every configured source, applies the Getting Things Done method, and keeps the task queue as GitHub issues in a private repo. Run it directly or schedule it on the Mac. An agent such as Claude Duet can use the GitHub queue to pick up work.

GTD is the first module of a broader life management plugin. Later modules read the same repo context. See [the architecture](clear-head-architecture.md) for how the skill, repo, and local state are split.

## Environments

Each environment, such as home or work, has its own GTD repo. The method is the same everywhere. Only the sources and context differ. Home might list several email accounts and GitHub. Work might add Teams, meetings, and decision issues, and Slack once a connector exists.

## Setup

The skill creates or connects the environment's GitHub repo and labels, then finds the skills and connectors installed on the Mac and asks what you want tracked. For each source, it copies a starting template from the skill into the repo's `sources/` folder and fills in the adapter, account, scope, evaluation rules, and the source actions that adapter can actually perform. Templates cover email, Teams, meeting action items, iMessage through the existing Messages skill, GitHub, and the calendar. Setup verifies each source read-only and asks how far back the first scan should look. The default is 1 month.

The repo is the official source list. A run only uses sources listed in the repo. Credentials stay in the connectors.

## Context

The repo holds the context GTD uses to judge and prioritize items:

- **Focus areas and roles** live as files in the repo. They change rarely.
- **Weekly priorities** live as issues. They change every review.
- **Key contacts** are prioritized across sources and can limit a source to those contacts. `context/contacts.yml` holds names, roles, priority, email addresses, and phone numbers. The repo is private.

## GTD workflow

1. **Capture.** Read every configured source through its existing skill or connector and accept direct requests from the calling conversation. For email, read everything left in the inbox and scan sent mail for requests you made. Capture never changes a source. Report any source the run could not read.
2. **Clarify.** Decide whether each item requires action, using the repo's context and each source's evaluation rules. zero-inbox's `zb-action-required` label is a strong hint, not the decision. Unflagged items with nothing for GTD are left alone and not reported. Write a concrete next action. When it is unclear, open an `identify` issue and ask at the next interactive run's confirm step. Apply the two-minute rule by opening a `next-action` issue and proposing the action, such as a drafted reply, in the confirm step. The issue closes when the approved action succeeds. Leave reference material in its source. When you have already acted outside GTD, such as replying to the thread behind an issue, propose closing the issue or moving it to `waiting`.
3. **Organize.** Give outcomes that need multiple actions a project issue and link its next action. Propose calendar events for date-specific commitments, route work that depends on someone else to `waiting`, including requests you sent, and possible future work to `someday-maybe`. When the same request arrives from more than one source, link every source reference to one issue.
4. **Reflect.** Run a weekly review of the inbox, projects, next actions, waiting items, calendar, someday list, and weekly priorities. Flag active projects that need a next action and waiting items that need follow-up. When incoming work keeps landing outside the current focus areas, open an issue proposing a focus change. Do not change the focus files without approval.
5. **Engage.** Show the `next-action` queue for people or agents to pick from. Use prior issues, comments, and linked sources for context. Record pickup, pauses, and completion in GitHub.

[GTD workflow](https://gettingthingsdone.com/what-is-gtd/) · [GTD Weekly Review](https://gettingthingsdone.com/wp-content/uploads/2016/04/GTD-WeeklyReview.pdf)

## Who decides

GTD decides the disposition of every item: next action, project, waiting, calendar, someday, reference, or no action. It is the only part that loads the full context, so the decision stays consistent across sources and environments.

Source files describe how to read a source, what is in scope, and which source actions it supports. They can also hold evaluation rules for that source, such as skipping bots or favoring key contacts. Upstream skills, such as zero-inbox, and delegated skills, such as meeting recap, provide hints. GTD makes the final call on every item.

GTD and zero-inbox run independently on their own schedules. GTD never adds, removes, or changes source labels, so zero-inbox needs no changes.

The user decides every change to a source. GTD proposes; nothing in a source changes without approval.

## Scan checkpoints

A source with a queue, such as the inbox, needs no checkpoint. Each run lists the whole queue and skips items already processed. Mail leaves the queue when it is archived.

For stream sources, keep a checkpoint in local state for each source and scope. Scan from that timestamp through the start of the current scan, with a short overlap for late arrivals. Use the connector's cursor where available. Save the scan's start time as the next checkpoint once every item in the window has its issue, comment, or seen entry. An item that never got an issue is clarified again on the next scan. See [the architecture](clear-head-architecture.md).

Record processed source IDs and revisions in local state, including items that produced no task. Skip versions already processed before sending content for triage. For changed items, check the linked issue before creating another one.

Local state is a cache. Issues carry their source references. If local state is lost, the next run rescans with a wider overlap and checks issues for each source ID before creating one.

## GitHub issue rules

| Status | Rule |
| --- | --- |
| Unlabeled or `identify` | Needs clarification. |
| `next-action` | The issue describes a concrete action someone can take now. |
| `in-progress` | Work has started. An agent keeps the `owner:agent` label the user added. |
| `waiting` | Record who or what the work depends on and keep the ownership label. |
| `someday-maybe` | Revisit during review. |
| Closed | Record the outcome when completing the issue. |

Type labels are separate from status: `project` for outcomes with several actions, `priority` for a weekly priority, and `decision` for a recorded decision with its context and outcome. Use one workflow status at a time. Only the user adds `owner:agent` or otherwise marks an issue ready for an agent. Only `next-action` issues appear in the pickup queue. `owner:agent` tracks ownership across status changes.

## Source actions

Capture and clarify are read-only. GTD proposes source actions and waits for approval in an interactive run. Scheduled runs leave proposals pending, and the next interactive run, `/clear-head cleanup`, or the weekly review shows them.

For email, GTD never touches labels. It proposes archive by default, or trash on request, in two cases only:

- Mail linked to issues, once every linked issue has closed. GTD never archives mail with open work, though zero-inbox may archive unflagged mail on its own.
- Mail flagged `zb-action-required` that GTD judged no action or reference.

Everything else in the inbox is left for zero-inbox. A new reply to a thread with a closed issue opens a new issue that links the old one.

Teams offers no source actions with today's connectors. iMessage offers only approved replies. The calendar informs planning but never drives it. GTD reads it for conflicts, prep, and potential action items, and adds events only after approval.

Issues keep the source ID, a summary, and the relevant details, so they stand alone if the source is archived or trashed. Never act on a source item whose issue failed to save. Recheck each item before acting and skip it if it changed.
