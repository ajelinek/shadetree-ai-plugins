# Changelog

## 0.2.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/writing-voice/` (was `~/.shadetree-ai-plugins/writing-voice/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.1.0 — 2026-11-30

- First release. Cleanup, new-writing, audience, editing, and AI-tell rules, with the voice coming from a saved profile. Setup, show, edit, and reset; learn mode builds a profile from your sent mail and documents.
- The profile is saved in `config.json` through the `storage` plugin. Without one, a neutral default voice is used.
- Every profile change is shown as a difference and saved only after approval. Learn mode is read-only and saves only the approved rules and source counts.
