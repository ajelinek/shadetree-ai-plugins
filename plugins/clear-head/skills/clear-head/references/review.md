# Weekly review

The review keeps the system trusted. Work through each step with the user, in order, and keep it moving. Take the run lock and run recovery, as SKILL.md describes.

Based on the [GTD Weekly Review](https://gettingthingsdone.com/wp-content/uploads/2016/04/GTD-WeeklyReview.pdf).

## Get clear

1. **Inbox.** Run capture phases 1 to 3 under this run's lock, so every source is current. Skip the capture's own lock take and its Confirm, which step 2 covers. Then show open `identify` issues and ask each question.
2. **Pending proposals.** Show and confirm them as [actions](actions.md#confirm) describes.

## Get current

3. **Next actions.** List open `next-action` issues with their open to-dos. Ask which are done, stale, or no longer wanted. Tick done to-dos as [repo](repo.md#to-do-lists) describes, and close done issues with their outcome. Point out open issues that look like the same work, and offer to merge them: comment on the one to close, `Merged into #<n>`, and close it.
4. **Projects.** For each open `project` issue, gather its actions: sub-issues, plus issues whose body says `Part of #<n>` ([queries](repo.md#queries)). Then:
   - **Stalled.** Flag a project with no open action labeled `next-action`, `in-progress`, or `waiting`. Propose a next action, from a `doable now` or newly unblocked Plan step when there is one.
   - **Tick.** Offer to tick each Plan step whose issue has closed.
   - **Promote.** Offer to mark `blocked on` steps `doable now` once their blocker clears, such as a ticked step or a passed date, or `waiting on` someone when that's what's left. Ask the user when you can't tell.
   - **New steps.** Offer the proposed steps and changes from GTD's comments on the project that the Plan doesn't have yet, one by one, for the user to accept, change, or drop.
   - **Done.** When every step is ticked, offer to close the project with its outcome.

   Apply what the user approves as one [Plan edit](repo.md#plan-edits) per project, then create the issues for promoted and new steps as [step issues](repo.md#step-issues) describes. A step the user dictates, such as the next action for a stalled project, is added to the Plan and gets its issue the same way. A project with no Plan markers gets only the stalled check, and its new action is created with `--parent <n>` and `Part of #<n>`.
5. **Waiting.** List `waiting` issues with who and since when. Flag items past their follow-up date, or older than a week with no date, and propose a follow-up, such as a drafted nudge.
6. **Calendar.** Look back over the past week for loose ends, such as meetings with promised follow-ups that have no issue. Look ahead at the next two weeks for prep, travel, deadlines, and conflicts. Propose issues or events; book nothing without approval.
7. **In progress.** List `in-progress` issues untouched for a week and ask whether they are paused or done.

## Get creative

8. **Someday.** Walk the `someday-maybe` list. Ask what to activate, keep, or close.
9. **Weekly priorities.** Close last week's `priority` issues with how they went. Ask for this week's and open one `priority` issue each.
10. **Focus.** Compare the week's new work against `context/focus.md` and `context/roles.md`. When incoming work keeps landing outside the current focus areas, open an issue proposing a focus change. Don't edit the focus files without approval.

Release the lock while waiting for the user and take it again before writing, as [actions](actions.md#confirm) describes. Save each answer to `pending.json` as soon as the user gives it, which needs no lock, and before acting on it. Change status as [repo](repo.md#labels) describes, so an issue never carries two status labels.

Finish with a short summary: issues closed, created, and moved, Plans edited, projects still stalled, follow-ups proposed, and this week's priorities.
