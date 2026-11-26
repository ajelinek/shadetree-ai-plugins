# Weekly review

The review keeps the system trusted. Work through each step with the user, in order, and keep it moving. Take the run lock and run recovery, as SKILL.md describes.

Based on the [GTD Weekly Review](https://gettingthingsdone.com/wp-content/uploads/2016/04/GTD-WeeklyReview.pdf).

## Get clear

1. **Inbox.** Run capture phases 1 to 3 under this run's lock, so every source is current. Skip the capture's own lock take and its Confirm, which step 2 covers. Then show open `identify` issues and ask each question.
2. **Pending proposals.** Show and confirm them as [actions](actions.md#confirm) describes.

## Get current

3. **Next actions.** List open `next-action` issues. Ask which are done, stale, or no longer wanted. Close done ones with their outcome.
4. **Projects.** For each open `project` issue, check that it has an open linked `next-action` or `waiting` issue. Flag every active project with no next action and propose one.
5. **Waiting.** List `waiting` issues with who and since when. Flag items past their follow-up date, or older than a week with no date, and propose a follow-up, such as a drafted nudge.
6. **Calendar.** Look back over the past week for loose ends, such as meetings with promised follow-ups that have no issue. Look ahead at the next two weeks for prep, travel, deadlines, and conflicts. Propose issues or events; book nothing without approval.
7. **In progress.** List `in-progress` issues untouched for a week and ask whether they are paused or done.

## Get creative

8. **Someday.** Walk the `someday-maybe` list. Ask what to activate, keep, or close.
9. **Weekly priorities.** Close last week's `priority` issues with how they went. Ask for this week's and open one `priority` issue each.
10. **Focus.** Compare the week's new work against `context/focus.md` and `context/roles.md`. When incoming work keeps landing outside the current focus areas, open an issue proposing a focus change. Don't edit the focus files without approval.

Release the lock while waiting for the user and take it again before writing, as [actions](actions.md#confirm) describes. After `lock release`, drop `GTD_RUN_TOKEN` from every later call, including `pending set` and `pending edit`, until the next `lock take` gives a new token. A call that still carries the released token fails as lease lost, and the user's answer is never saved. Save each approval before acting on it. Change status as [repo](repo.md#labels) describes, so an issue never carries two status labels.

Finish with a short summary: issues closed, created, and moved, projects still missing a next action, follow-ups proposed, and this week's priorities.
