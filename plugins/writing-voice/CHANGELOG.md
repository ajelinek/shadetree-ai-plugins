# Changelog

## 0.1.0 — 2026-11-30

- First release. Cleanup, new-writing, audience, editing, and AI-tell rules, with the voice coming from a saved profile. Setup, show, edit, and reset; learn mode builds a profile from your sent mail and documents.
- The profile is saved in `config.json` through the `storage` plugin. Without one, a neutral default voice is used.
- Every profile change is shown as a difference and saved only after approval. Learn mode is read-only and saves only the approved rules and source counts.
