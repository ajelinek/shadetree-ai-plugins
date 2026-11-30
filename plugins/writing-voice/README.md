# Writing Voice

Writes and cleans up the things you send to people: docs, proposals, specs, emails, Slack messages, GitHub issues, PR descriptions, and review comments. The result sounds like you. It also strips the words and patterns that mark text as AI-written.

Your voice comes from a short profile you approve. Learn mode can build it from your own sent mail and documents, or you can write it yourself. Without a profile, Claude uses a plain, direct default voice.

## What you can ask

- `/writing-voice` followed by what you need, or just ask in plain words: "clean up this email", "draft a PR description from these notes", "tighten this status update".
- `/writing-voice learn` reads a sample of your sent mail and documents and proposes a profile. You approve it before anything is saved.
- `/writing-voice setup` writes or edits the profile by hand. Paste your own rules or answer a few short questions.
- `/writing-voice show` prints your current profile.
- `/writing-voice reset` removes the profile after you confirm, so the default voice applies again.
- `/writing-voice edit <change>` changes one rule at a time, such as `/writing-voice edit stop using exclamation points`. You can also just say it: "add that I never say 'circle back'". Claude shows the change and saves it once you agree.

### How the profile changes the writing

- **Cleanup** fixes spelling, grammar, structure, and flow, and keeps your meaning, tone, and order. It never comes back longer. If reordering would help, Claude asks first. Your own text wins: Claude won't add or remove contractions, a sign-off, or other habits just to match the profile. Words on your avoid list are the exception and are removed.
- **New writing** starts with the point and stays short. Your profile rules decide the details, such as how you open, how long you run, and how you sign off.
- **Audiences:** the profile can hold separate rules for email, Slack, docs, GitHub, and external writing. Claude uses the ones that fit what you're writing.
- **Words to avoid** in your profile are stripped along with the common AI tells, in cleanup and new writing.
- **Your rules win** over the default voice and, if you say so, over a listed AI tell. Claude checks with you before saving a rule like that.

[Example profile](skills/writing-voice/assets/example-config.json)

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `writing-voice`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install writing-voice@shadetree-ai-plugins`.

### Requirements

- The **`storage`** plugin from the same marketplace. Writing Voice saves your profile through it. Claude Code installs it for you. In Claude Desktop, install it yourself. Storage needs [`uv`](https://docs.astral.sh/uv/getting-started/installation/) on your PATH. Without it, writing still works with the default voice, but nothing can be saved.
- Optional, for learn mode: a **mail connector** that can read your sent mail, and a **document connector** that can read docs you wrote. You can also point learn mode at local files or paste samples instead.

## Privacy

- Learn mode is read-only. It reads through your own connectors and never sends, drafts, labels, moves, or marks mail as read, and never edits documents.
- It reads only your sent mail and documents you wrote, and checks that the account is yours first.
- The saved profile holds only the rules you approved, your sign-off line, and how many items were read from each source. It never holds message text, other people's names, email addresses, or phone numbers.
- Writing and cleanup send nothing anywhere. Claude returns the text to you.

## Your data

Everything the plugin keeps is in `~/.shadetree-ai-plugins/writing-voice/`:

- `config.json`: your voice profile.

Uninstalling the plugin leaves this folder in place. Delete it to remove your profile.
