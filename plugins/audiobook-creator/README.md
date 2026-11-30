# Audiobook Creator

Turns a document into a chaptered `.m4b` audiobook, using a speech model that runs on your own machine. Your text is never uploaded, and there is no per-use cost.

The file has real chapter markers, so Apple Books, Podcasts, Overcast and similar apps give you chapter navigation, resume position, and speed controls. Save it to a folder your phone syncs, and it shows up there.

## What you can ask

- "Turn this report into an audiobook."
- "Make this something I can listen to on my commute. Use a male voice."
- "Read this onboarding guide as a noir detective story."
- "Turn these release notes into a kids' bedtime story."

There are two modes:

- **Plain narration** reads your text as written, in one voice.
- **Story mode** starts when you name a theme. Claude rewrites the material as a story in that theme, keeping the facts, and splits narrator and character lines across voices.

Claude always asks where to save the file. There is no default folder.

## Install

- **Claude Desktop:** Customize → Plugins → (+) → Add marketplace → `ajelinek/shadetree-ai-plugins`, then install `audiobook-creator`.
- **Claude Code:** `/plugin marketplace add ajelinek/shadetree-ai-plugins`, then `/plugin install audiobook-creator@shadetree-ai-plugins`.

### Requirements

- **`uv`** on your PATH. [Install uv](https://docs.astral.sh/uv/getting-started/installation/). The plugin warns you at the start of a session if it is missing.
- **`ffmpeg`** on your PATH: `brew install ffmpeg` on macOS, `apt install ffmpeg` on Debian/Ubuntu, `winget install ffmpeg` on Windows.
- **Internet access once**, for the first run. See Setup.

## Setup

The first time you ask for an audiobook, Claude checks for `ffmpeg` and downloads the Kokoro speech model (about 120MB) from its public GitHub release. If something is missing, Claude tells you the exact command to fix it. Every run after that works offline.

## Privacy

- Speech is generated on your machine. Your text does not leave it.
- The only network call is the one-time model download.
- The plugin writes the finished `.m4b` to the folder you name, and nothing else outside its own data folder.

## Your data

Everything the plugin keeps is in `~/.shadetree-ai-plugins/audiobook-creator/`:

- `cache/models/`: the speech model (about 120MB). Safe to delete; it downloads again on next use.
- `logs/`: a log of setup checks and jobs.

Your audiobooks are not stored here. They go to the folder you chose.

Uninstalling the plugin leaves this folder in place. Delete it to remove the model and logs.

## Limits

- **Markdown or pasted text in.** Convert a PDF, Word file, or web page to markdown first.
- **It takes a while.** Synthesis runs on your CPU at roughly half the length of the finished audio, so a one-hour audiobook takes about 30 minutes. Claude reports progress while it works.
- **No resume.** If Claude Desktop restarts or the plugin updates mid-run, the job is lost. Ask again and it starts over.
- **Six voices**, three female and three male, with US and UK accents. No custom or cloned voices, and in story mode you cannot pick which voice plays which character.
- **Story mode varies.** Two runs of the same document will not sound the same.
- One document per audiobook. No background music or sound effects.

Speech synthesis by [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx).
