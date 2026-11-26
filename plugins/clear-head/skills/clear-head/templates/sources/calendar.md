---
type: calendar
adapter: google calendar connector   # or outlook calendar
account: reader@example.com
look_ahead: 14 days
look_back: 7 days                    # for the weekly review
actions:
  available: [add-event]             # only if setup verified a writer
---
The calendar informs GTD but never drives it. Events never create work on their own
schedule, and GTD never moves, declines, or edits an event.

Each run reads the look-ahead window and uses it four ways:
  - Context for clarify: judge new items against what is booked.
  - Conflicts: overlapping events become proposals naming both events, for the user to resolve.
  - Potential actions: an unanswered invitation, a meeting with no agenda or prep, travel
    with no booking, or a deadline with no linked issue becomes a clarify candidate.
  - Planning: review and engage use free time to suggest which next actions fit.

Item: key kind = event, id = event ID, rev = the event's last-modified time.
Add event: only after approval, with the gtd-source key in the description, so recovery can
find it. With no writer, a dated commitment becomes a next-action issue with the date in
its title.
