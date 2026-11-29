# Changelog

## 0.4.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/zero-inbox/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- The retention policy is read and saved through the new `storage` plugin's tools instead of file edits, so Claude needs no access to the folder. `plugin.json` declares `storage` as a dependency, so Claude Code installs it with zero-inbox.

## 0.3.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/zero-inbox-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/zero-inbox/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.2.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/zero-inbox/` (config.json, top-level `accounts` key), shared by Claude and Codex; `SHADETREE_AI_PLUGINS_HOME` moves the root. Earlier data is not moved; the plugin starts fresh.
- Saves are atomic (temp file plus rename) and the home is owner-only.
- Removed the caller-supplied config path; the plugin home is the only location.
- `assets/example-config.yaml` is now `assets/example-config.json`.
- README: "Your data" section in the shared shape, and slash commands in the short `/zero-inbox <mode>` form.
- Doctor is its own mode, `/zero-inbox doctor` (`setup --doctor` remains an alias). It reports the `config.json` path, whether it exists and parses with a matching `accounts` entry.

## 0.1.0 — 2026-11-25

- Packaged the Zero Inbox skill from `gtd-with-claude` as a skills-only plugin, with setup, doctor, scan, process, cleanup, and the example retention policy.
