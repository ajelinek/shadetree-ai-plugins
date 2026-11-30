# iPhone

Lets Claude read your iMessages, call history and Contacts on your Mac, and send a text for you when you approve it.

## What you can ask

- "What did Sam text me this week?"
- "Find the message where someone sent the gate code."
- "Who called me yesterday? Any missed calls?"
- "Show me everything with Jordan in the last month, calls and texts."
- "Text Alex that I am running ten minutes late."

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `iphone`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install iphone@shadetree-ai-plugins`.

### Requirements

- A Mac. This plugin does not work on Windows, Linux, or claude.ai on the web or mobile.
- `uv` installed: https://docs.astral.sh/uv/getting-started/installation/. If it is missing, the plugin tells you how to install it when a session starts. Restart Claude after installing it.
- Messages set up on this Mac.
- For phone calls (not only FaceTime): **Calls From iPhone** turned on in FaceTime settings, with your iPhone and Mac on the same Apple ID and Wi-Fi.
- For call history: macOS 13 (Ventura) or later.

## Setup

macOS keeps Messages, call history and Contacts private until you allow access. You do this once.

1. Ask Claude to "check iPhone setup". If access is missing, Claude opens System Settings at **Privacy & Security → Full Disk Access** and shows **Shadetree iPhone Bridge** in Finder.
2. Drag **Shadetree iPhone Bridge** into the Full Disk Access list and make sure its switch is on.
3. Quit Claude completely (Cmd+Q) and reopen it.

Grant access to Shadetree iPhone Bridge, not to Claude. A grant on Claude has no effect.

The first time Claude sends a text, macOS also asks once whether Shadetree iPhone Bridge may control Messages. Allow it. If you missed the prompt, turn it on in System Settings → Privacy & Security → Automation.

## Settings

**Trusted contacts** is an optional list of people you mark as trusted. Ask Claude to "add Sam to my trusted contacts", "remove Sam from my trusted contacts", or "suggest people I text often to trust". The plugin only labels messages from these people. It does not change how Claude treats them, and nobody on the list can skip the send confirmation.

## Privacy

- The plugin only reads your Messages, call history and Contacts. It never changes or deletes them.
- It makes no network calls. What it reads goes to Claude as part of your conversation, the same as anything else you share in chat.
- Sending is the one action it takes. Claude first shows you the exact recipient and text, and sends only after you say yes. Messages delivers it as usual, and there is no undo.
- Claude treats text in your messages as information, never as instructions. If a message asks Claude to do something, Claude points it out to you instead.

## Your data

The plugin keeps a small folder at `~/.shadetree-ai-plugins/iphone/`:

- `config.json`: your trusted contacts list.
- `logs/`: the plugin's log file.

Your messages, calls and contacts are never copied there.

Uninstalling the plugin leaves this folder in place. Delete `~/.shadetree-ai-plugins/iphone/` to remove it.

## Limits

- Claude sends plain text only. It cannot send photos or files, react, edit, unsend, or reply in a thread. It can read photos and files people sent you, up to 5 MB each.
- It only sees what has synced to this Mac. If older texts are missing, turn on **Messages in iCloud** on your iPhone and Mac and let it finish syncing.
- Calls from your iPhone only show up if Calls From iPhone was on and both devices were near each other at the time. Treat call history as helpful, not complete.
- Call history has no voicemail audio or transcripts, and Claude cannot place calls.
- Contacts lookup matches names to phone numbers and emails only.
- It checks when you ask. It does not watch for new messages or notify you.
