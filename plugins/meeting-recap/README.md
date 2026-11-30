# Meeting Recap

Turns a meeting transcript into a short recap you can read in under a minute: decisions, action items with owners and due dates, topics, and open questions.

It never makes up a name or a date. An action item with no clear owner says `UNASSIGNED`, one with no stated deadline says `TBD`, and anything Claude inferred rather than heard is marked as such.

## What you can ask

- "Summarize this transcript." (paste it, or attach a `.vtt`, `.srt`, or text export from Teams, Zoom, Otter and similar tools)
- "What did we decide in this call, and who owes what?"
- "Recap this morning's architecture sync." (needs a Microsoft 365 connector, see below)
- "Give me the full blow-by-blow on the pricing discussion." (after a recap)
- "Draft a follow-up email with the action items."

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `meeting-recap`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install meeting-recap@shadetree-ai-plugins`.

### Requirements

- Python 3 (`python3`), which runs the bundled transcript parser.
- Optional: a **Microsoft 365 connector** in Claude. With it, you can name a meeting and Claude finds it on your calendar, confirms which one if there are several, and pulls the Teams transcript, the meeting chat, referenced files, and related email. Without it, paste the transcript or hand over the file.

## How the recap reads

- **Length scales with the meeting.** A standup gets a few lines. A full day or a multi-day event gets a short summary on top and a section per session below it.
- **Decisions are kept apart from discussion.** "Let's go with B" is a decision. "What if we tried B" is an open question. A decision reversed later in the meeting is recorded as it ended.
- **Chat counts, and is labeled.** A commitment typed in the meeting chat is recorded and tagged `[chat]`.
- **Shared links and images get lookup tables.** Images are opened and described by what they show. Links are listed with what was said about them, but not opened unless you ask.
- **Files and email are context only.** They help explain what "the deck" meant. They cannot add anything to the recap that the meeting did not cover.

## Privacy

- Claude reads your transcript and writes the recap in the conversation. Nothing is posted anywhere.
- Links shared in the meeting are not opened unless you ask.
- Images shared by link are opened so Claude can describe them. Images on your organization's file hosts (for example SharePoint) are opened only after Claude asks you.
- Claude drafts follow-up messages only when you ask, shows you the exact text, and sends nothing without your confirmation.
- A transcript or chat fetched from Microsoft 365 is written to a temporary file for the session. Claude offers to save it somewhere lasting, and only does so where you choose.

## Your data

This plugin keeps nothing in `~/.shadetree-ai-plugins/meeting-recap/`. If that folder exists on your machine, it is safe to delete, before or after you uninstall.

## Limits

- **Teams transcripts are often blocked by your tenant.** Your Microsoft 365 admin may have turned off transcript access, meetings you did not organize can return a permissions error, and a `.vtt` file stored in SharePoint or OneDrive cannot be read through the connector. Claude tells you which one it hit and asks for the file. Calendar, chat, files, and email still work.
- **Google Meet transcripts are not fetched.** Export the file from Google Drive and hand it over.
- **Chat placement is approximate.** A chat message sitting next to a remark is never taken as a reply to it.
- **Only links and images that appear as text are found.** A URL read out loud, or a screenshot with no link or filename left behind, is missed. The recap says an image was shared but not captured rather than guessing.
- **Quality follows the transcript.** Without speaker labels, ownership is less reliable, and Claude warns you up front.
- One meeting per recap. It does not transcribe audio, track whether action items get done, or post to tools like Jira or Asana.
