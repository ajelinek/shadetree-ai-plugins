---
type: meetings
adapter: meeting-recap skill
scope: meetings the user attended that have a transcript
window: checkpoint
transcript_lookback: 7 days
initial_window: 1 month
evaluate:
  extract: action items and commitments involving the user, by them or owed to them
actions:
  available: []
---
Transcripts can appear hours after a meeting. List meetings from <checkpoint minus
transcript_lookback> through the start of the run.

Item: key kind = meeting, id = meeting event ID, rev = transcript ID.
A meeting with no transcript yet is not an item and doesn't block the checkpoint. A later
run picks it up. A meeting that leaves the lookback with no transcript is reported once, then recorded in the
source's seen file with rev `none` and disposition `no-transcript` so it isn't reported again.

Use meeting-recap only to extract action items and commitments involving the user.
Decline its offer to save, send, or post anything.
Commitments the user made become next actions; commitments others made to the user
become waiting items.
