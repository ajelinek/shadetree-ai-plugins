# Changelog

## 0.2.0 — 2026-12-01

- The broker now serves every plugin home under `~/.ai-shared-state/<plugin>/` (override: `AI_SHARED_STATE_HOME`). Skills reach data only through these tools; plugin code finds the same folder from the shared path rule.

## 0.1.1 — 2026-11-30

- README rewritten for people installing the plugin.

## 0.1.0 — 2026-11-28

- First release: `storage_get`, `storage_put`, `storage_patch`, `storage_append`,
  `storage_delete`, `storage_list` and read-only `storage_query` over
  `~/.shadetree-ai-plugins/<plugin>/`, with `if_rev` revision checks (`"absent"` to create
  only) under a per-plugin lock.
