# Process the inbox

Use the active account's label descriptions and examples. Record today's date in the user's time zone. Collect in-scope Inbox messages before changing membership so paging stays stable.

## Read in two passes

1. **First pass.** Classify from sender, subject, preview, and received date. Settle only clear cases, such as routine promotions and receipts.
2. **Second pass.** Read the full thread for every message the first pass could not settle with confidence. Never choose "leave untouched" from metadata alone.

Weigh the thread state and age along with the content:

- **The user's reply is last.** The thread is most likely done, unless the reply promises something still open or waits on a dated answer.
- **Someone else's question or request is last and unanswered.** It needs action.
- **Quiet for weeks with nothing open.** Treat it as done.
- **Old notices and offers.** Once their relevance has passed, treat them as done.

Note every future date the thread depends on, such as an event, appointment, deadline, delivery, or "we'll follow up by" date.

## Choose an outcome

Outcomes 1 and 2 can both apply. Mark a message with both `zb-action-event` and `zb-action-required` when it depends on a future date and also needs a separate action, such as a payment, form, or reply.

1. **Wait on an event or date.** Mark with `zb-action-event` and keep the message in the Inbox when it depends on a future date. This covers invitations, appointments, reservations, registrations, school or community events, deadlines, deliveries, schedule changes, and RSVPs. Skip the marker when every date in the thread has already passed. If a calendar connector is available, look for a matching calendar entry (see [Calendar details](#calendar-details)).
2. **Keep for action.** Flag requests, obligations, likely follow-up, and unclear requests that may need attention with `zb-action-required`. An unresolved order dispute qualifies. Keep already flagged mail in the Inbox and call out stale flags.
3. **Keep a standout promotion.** Leave verified, relevant offers untouched. Check terms and known interests. A free offer costs $0 without a required purchase, fee, or subscription. A paid deal needs an unusually strong discount against a credible normal price. Unclear pricing or unverified savings can fit a routine promotion label.
4. **Archive with retention.** For mail requiring no follow-up, choose a clearly matching label. If several fit, choose the longest duration, with indefinite retention longest. Reuse a single exact marker that matches the chosen label. Leave mail with a different or additional retention marker in the Inbox and report the conflict. Mail already past expiry can still be archived for a later cleanup run.
5. **Leave untouched.** Use this only after a full read leaves the evidence or policy fit uncertain, including a tie between equally applicable labels of the same duration. Give the reason for each message in the report.

## Release passed dates

For each Inbox message already marked `zb-action-event`, reread the thread to find its last relevant date. Once that date is before today, remove `zb-action-event`. If the message also has `zb-action-required`, keep it in the Inbox and stop there. Otherwise archive the message with a retention label chosen as in outcome 4. If no label clearly fits, or a newer message in the thread adds an open request or a later date, keep it in the Inbox and report it. Keep the message marked when its date is unclear, and report it as stale.

## Calendar details

When a calendar connector is available, search the user's calendar by date and title for the event or date the message depends on.

- **No matching entry.** Keep the message marked `zb-action-event` in the Inbox so the user can add the event.
- **A matching entry.** Add the useful details from the email that the entry lacks to a section at the end of the event description. These details include the address, parking, what to bring, cost, links, confirmation numbers, contacts, and the source email's subject, sender, and link. The section looks like this:

  ```text
  🤖 jelly-bot-details
  - Parking: Lot C, $5 cash
  - Bring: signed permission slip
  Source: "Spring concert" from Lincoln Elementary, 2026-11-20 <link>
  Updated 2026-11-28
  ```

  Change only that section and leave the rest of the description as it is. If the section exists, merge the new details into it, drop duplicates, and refresh the `Updated` date. Never change the event's time, place, title, or attendees, and never create, delete, or RSVP to events. If the email's time or place differs from the entry, add a `- Differs from email:` line and keep the message marked `zb-action-event`.

  Once the update is confirmed, or the entry already holds every detail, remove `zb-action-event` if it has one. If the message also has `zb-action-required`, keep it in the Inbox. Otherwise it needs no follow-up, so archive it under outcome 4. If the update fails or the entry can't be edited, keep the message marked `zb-action-event` and report it.

A dry run makes no calendar writes. It reports the event it found and the exact lines it would add.

## Apply and report

On apply, recheck Inbox membership and current markers before adding or removing `zb-action-event` or `zb-action-required`, or archiving. Reread the calendar entry immediately before updating it. Skip changes the current state invalidates. If the marker is set but archiving fails, a later run can reuse it after rechecking eligibility.

The report covers:

- The reviewed and remaining scope.
- Archives grouped by retention label.
- Counts of newly flagged mail.
- New `zb-action-event` mail, with each date, time, and place, and whether a calendar entry was found.
- Calendar entries updated with `jelly-bot-details`.
- `zb-action-event` mail released because its date passed.
- Mail left untouched, with the reason for each.
- Other exceptions.

Group repetitive mail by sender or type. Include standout offer terms, expiry, and message links when available.
