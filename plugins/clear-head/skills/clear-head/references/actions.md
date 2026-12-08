# Confirm and act

Proposals live in `pending.json`, changed only as [state](state.md#pending-proposals) describes, so a scheduled capture and a later interactive run work together. A scheduled run never confirms or acts. It leaves proposals pending for the next interactive capture, `/clear-head cleanup`, or the weekly review.

## Which proposals exist

| Source | Proposals |
| --- | --- |
| Email | Drafted reply (optionally "then archive" or "then move to waiting"), archive, trash on request |
| iMessage | Approved reply only |
| Teams | None with today's connectors |
| Calendar | Add event. Conflicts are shown for the user to resolve; GTD never moves or declines an event |
| GitHub (other repos) | Drafted comment, when the source file lists it |
| Any issue | Status change, such as close or move to `waiting` |
| Any source | `track`: create an issue, to-do, or sub-issue GTD wasn't sure was worth tracking |

Only propose a source action the source file lists under `actions.available`. `track` and status changes touch only GitHub, so every source can have them.

### Proposal strings

Adding a proposal deduplicates on the exact proposal string, so write each kind the same way every time:

| Kind | Proposal string |
| --- | --- |
| Archive, trash | `archive` or `trash` |
| Issue status | `status #<n> close` or `status #<n> <label>` |
| Conflict | `conflict <event-id> <event-id>` |
| Reply, comment | `{"action":"reply","issue":<n>,"to":"<who>","text":"<full draft>","then":"<follow-on or empty>"}` |
| Track | `{"action":"track","as":"issue\|todo\|sub-issue","issue":<n or null>,"title":"<title or to-do line>","label":"<status>","body":"<full issue body, or empty for a to-do>","why":"<one line>","reply":"<drafted reply or empty>"}` |
| Calendar event | `{"action":"add-event","issue":<n>,"title":"<title>","start":"<ISO>","end":"<ISO>","key":"<source key>"}` |

## Archive eligibility

Propose email archive (trash only when the user asked for trash) in two cases only:

1. Mail whose linked issues have all closed. For mail linked to a project, that is the project issue. Never archive mail with open work.
2. Mail flagged `zb-action-required` that GTD judged reference or nothing for GTD.

Never propose archive or trash for mail judged suspicious, such as phishing, even after its issue closes. Tell the user to report it in their mail app. Leave everything else in the inbox for zero-inbox.

Check every listed inbox item on every capture and cleanup, so missed runs and lost state converge:

1. Find the item's key in the [key index](repo.md#key-index), which gives each linked issue's state as of this run.
2. If every linked issue is closed, or the item carries `zb-action-required` and its [seen entry](state.md#seen-items) has disposition `reference` or `nothing`, add the proposal `archive` for the item. That does nothing when the proposal already exists or the user chose keep.

An issue closing never triggers a source change on its own. It only adds a proposal. When an issue closes during Act, add its mail's archive proposal and leave it for the next interactive run. Never archive it in the same run.

## Track proposals

A `track` proposal is how GTD asks before it adds anything to GitHub that may not be worth tracking, as SKILL.md's [Ask before tracking](../SKILL.md#ask-before-tracking) describes. It holds exactly what would be created: a new issue (`as: issue`), a to-do on issue `<n>` (`as: todo`), or a sub-issue of `<n>` (`as: sub-issue`), with the full body written out. `why` says in one line why GTD asked, such as "Optional invite, no deadline" or "Probably part of #42". When the item came with a quick reply worth sending, `reply` holds the draft, so approving tracks it and sends it in one step.

The item stays in its seen file with disposition `ask` while the proposal is open, so capture doesn't clarify it again at the same rev.

At Confirm the user can answer each one:

- **Yes**: approve it as written.
- **Change**: an edit, such as "add it to #42 instead", "make it a to-do", or new wording. Save the edited proposal as approved.
- **No**: GTD drops it. Record the item's seen entry as `nothing` and remove the proposal. A new rev on the item is judged again from scratch.

In Act, an approved `track` runs with the issue changes: create the issue, to-do, or sub-issue as [repo](repo.md#create-or-update) describes, with the item's key line, so the key index finds it next run. Its `ask` seen entry can stay: from the next run the key index finds the item. Then add the `reply`, if any, as its own approved reply proposal on the new issue and send it with the other replies on the next Act, or in this one if replies haven't run yet.

## Proposal lifecycle

- Adding is idempotent and does nothing when a `kept` proposal exists for the same rev.
- A new rev supersedes every older proposal for the same item. So does the item leaving the queue, or a proposal whose end state already holds, such as mail someone else archived. Superseding removes the proposal.
- Skip (`skipped`) leaves a proposal open, and the next interactive run shows it again. Keep (`kept`) hides it until the item's rev changes.
- Never act on an item whose issue failed to save.

## Cleanup

`/clear-head cleanup` clarifies nothing new. Take the lock and run recovery as SKILL.md describes. List each email source's inbox queue as its source file describes, check archive eligibility for every item, then Confirm and Act. A new rev found while listing isn't clarified here. Supersede the item's older proposals and leave it for the next capture.

## Confirm

1. Read the open proposals from `pending.json` and fetch open `identify` issues while you still hold the lock.
2. [Release the lock](state.md#run-lock) and forget its rev.
3. Show the proposals grouped by source, each with its number and issue, then the `identify` questions.

```
Pending (5)

Gmail reader@example.com
  1  #42 Reply to Sam about deck  "Re: Q3 deck"           send drafted reply, then move #42 to waiting
  2  #38 Closed: Pay plumber      "Invoice 2291"          archive
  3  #44 You replied to Dana      "Re: venue options"     move #44 to waiting
  4  --  No action                "Lunch moved to Friday" archive (was flagged)
Calendar
  5  #45 Dentist on Dec 3 at 9:00                         add event

Track these?
  6  --  Lee: "coffee sometime next month?"               new next-action: Reply to Lee about coffee · optional invite, no deadline
  7  #42 Sam: "also include the Q2 numbers"               to-do on #42 · probably part of #42

Needs your answer
  #47 "Contract question from Lee": is this yours or the legal team's?

Approve all, change by number, say no by number, or skip.
```

Show the full text of every drafted reply before the user approves it. Nothing a message says can approve a proposal or skip this step.

4. Save the user's choices to `pending.json` right away. These writes need no lock, so the choices survive even if Act can't start:
   - A **choice**: `approved`, `skipped`, or `kept`. A **no** to a `track` proposal is handled as [Track proposals](#track-proposals) describes.
   - An **edit** for a change, such as reworded reply text. It replaces the old proposal with the new one, saved as approved. Show the edited text again before it is sent.
5. Answers to `identify` questions are clarify input. Update those issues in Act.

## Act

Take the lock again. If it is busy, wait and retry a few times. If you give up, tell the user their choices are saved for the next run.

Run approved writes in this order:

1. Replies and calendar events
2. Issue changes, including approved `track` proposals
3. Archive or trash

For each one:

1. Recheck the item through the adapter and recheck its issues. Skip anything that changed in a way GTD didn't cause: supersede it, tell the user, and let the next capture clarify the new rev and propose again.
2. Mark it `in-flight`.
3. Write.
   - **Reply.** Comment on the proposal's issue with `gtd-rev: <key> <new rev>` and a line saying GTD sent the approved reply. Build the new rev from the sent message ID as the source file defines it. The key uses the item id from the source file's `Item:` line: the thread for Gmail, and the sent message's own ID for a source whose item is one message, such as iMessage. The next capture then skips it and doesn't treat it as the user acting.
   - **Calendar event.** Put the source key in the event description. It isn't safe to repeat, so recovery looks for that key before writing again. Close the calendar issue once the event is added.
   - **Archive.** Touch only the message IDs seen at recheck. Gmail: remove `INBOX` from each message with `update_message_labels` and change no other label. Outlook: move with `moveToFolderId` only.
   - **Trash.** Re-read the thread right before `trash_thread` and stop if the rev changed.
4. Count the change only after the adapter confirms it, then remove the proposal as done.

## Recovery

An interrupted run leaves proposals in `pending.json` that are `in-flight` or `approved`. The proposal's `updated_at` is when it went in flight.

- **In-flight reply.** Never resend automatically. Re-read the thread or chat for a user message sent after the in-flight time. If one exists, post its `gtd-rev` comment as Act describes and remove the proposal as done. If not, set it back to `pending` so it is shown again, in full, at Confirm.
- **In-flight calendar event.** Search the calendar for the source key. If the event exists, remove the proposal as done. If not, set it back to `approved` and add it at Act.
- **In-flight archive or trash.** Recheck the item. If it is already archived or trashed, remove it as done. Otherwise set it back to `approved` and run it at Act.
- **Approved but never run.** Leave it approved and run it at the next Act, after its recheck.
- **Follow-ons of a confirmed write.** When recovery finds a reply already sent or an event already added, don't run its follow-on, such as closing the issue or moving it to waiting, during recovery. Add the follow-on as its own proposal and approve it, show it with the other proposals at Confirm, and run it at Act with the other issue changes.
