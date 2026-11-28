# Changelog

## 0.2.0 — 2026-11-27

- The retention policy moved from `~/.config/inbox-zero/config.yaml` (YAML) to `~/.shadetree-ai-plugins/zero-inbox/config.json` (JSON, top-level `accounts` key), shared by Claude and Codex. `SHADETREE_AI_PLUGINS_HOME` moves the root.
- An existing YAML policy is converted once on first use when `config.json` has no `accounts`, and the YAML is renamed to `config.yaml.migrated`, never deleted. The legacy `~/.config/inbox-zero/retention.json` import still works.
- Saves are atomic (temp file plus rename) and the home is owner-only.
- Removed the caller-supplied config path; the plugin home is the only location.
- `assets/example-config.yaml` is now `assets/example-config.json`.
- README: "Your data" section in the shared shape, and slash commands in the short `/zero-inbox <mode>` form.
- Doctor is its own mode, `/zero-inbox doctor` (`setup --doctor` remains an alias). It reports the `config.json` path, whether it exists and parses with a matching `accounts` entry, and whether a legacy YAML is still waiting to be converted.

## 0.1.0 — 2026-11-25

- Packaged the Zero Inbox skill from `gtd-with-claude` as a skills-only plugin, with setup, doctor, scan, process, cleanup, and the example retention policy.
