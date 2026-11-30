# Storage

Storage is where other ShadeTree plugins keep their settings and saved data. Install it when a ShadeTree plugin lists it as a requirement (today that is Zero Inbox and Clear Head). With it, Claude can read and save that data for you without you granting folder access in Claude Desktop or Cowork.

## What you can ask

- "What has Zero Inbox saved?"
- "Show me my Clear Head settings."
- "Change that setting and save it."

Most of the time you will not talk to Storage directly. The plugins that need it use it in the background.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `storage`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install storage@shadetree-ai-plugins`. Claude Code also installs it for you along with any plugin that needs it.

### Requirements

- `uv` installed and on your `PATH`: https://docs.astral.sh/uv/getting-started/installation/. If it is missing, the plugin tells you how to install it when a session starts. Restart Claude after installing it.
- macOS or Linux.

## Privacy

- Everything stays on this machine. Storage makes no network calls.
- It only reads and writes inside `~/.shadetree-ai-plugins/`. It refuses any path that points outside a plugin's folder.
- Databases are read-only through Storage. Only the plugin that owns a database writes to it.
- It never holds API keys or passwords. Plugins that need keys keep them in your system keychain.
- Several Claude sessions can use the same plugin at once without overwriting each other's changes.

## Your data

Storage keeps nothing of its own. It works inside each plugin's folder, `~/.shadetree-ai-plugins/<plugin>/`, and adds a small `.storage.lock` file there when it writes.

Uninstalling a plugin, or Storage, leaves those folders in place. Delete `~/.shadetree-ai-plugins/<plugin>/` to remove that plugin's data.

## Limits

- Works in Claude Desktop, Claude Code and Cowork on this machine. It is not available from claude.ai on the web or mobile.
- A single saved document or record is at most 1 MB.
- A read returns up to 1,000 records, and a database query returns up to 1,000 rows and stops after 5 seconds.
