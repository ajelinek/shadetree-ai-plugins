# Changelog

## 0.5.0 — 2026-11-27

- Data moves to the host-neutral plugin home, `~/.shadetree-ai-plugins/pilot-light/` (`SHADETREE_AI_PLUGINS_HOME` moves the root), so every host on the machine shares it. The home is `chmod 700`.
- On the first start, `${CLAUDE_PLUGIN_DATA}/sessions/` -> `<home>/state/sessions/`, `${CLAUDE_PLUGIN_DATA}/handoffs/` -> `<home>/state/handoffs/` and `${CLAUDE_PLUGIN_DATA}/inbox/` -> `<home>/state/inbox/`, each only when the target is absent (never overwritten or merged). Older records' handoff paths are read as their new location.
- Settings move from `userConfig` / `pluginConfigs` to `<home>/config.json`, read with defaults. With no `config.json` yet, the values under `pluginConfigs["pilot-light"]` (or `pilot-light@<marketplace>`) in `~/.claude/settings.json` seed it once; settings files aren't read after that. Project-level `pluginConfigs` are not carried over.
- `/pilot settings` lists the settings and whether `config.json` is missing, ok or invalid (defaults in use); `/pilot set <setting> <value>` changes one, saved atomically and applied to the session at once. An invalid `config.json` is never written over, and a save that fails says so and leaves the setting unchanged. The settings no longer appear as `/config` rows.
- The hub's archived sessions and each session's cache clock move from Claude's plugin store to `<home>/state/hidden.json` and `<home>/state/clocks.json`, so every host shares them. The first start copies the stored values once, where the file isn't there yet.
- Every file pilot-light writes in the home (session records, inbox messages, handoffs, `config.json`, the state files) is written to a temp file beside it and moved into place, so another session never reads half a file. An inbox message still being written is never picked up or deleted (before, the hub could drop it).
- `SHADETREE_AI_PLUGINS_HOME` set to a bare `~` now means your home folder.
- A `state/hidden.json` or `state/clocks.json` that can't be parsed is never written over: it reads as empty, updates to it are skipped, and the log says so once. Both files are shared by all sessions; the last writer wins.

## 0.4.0 — 2026-11-26

- The band drops its bars for plain numbers split by `│` dividers, and the resets always show, at every width, down to the minute (`2h05m`, `3d4h12m`). The cache mode and hours sit beside the cache time, then Handoff, Hub and the last-handoff chip.
- The hub: a pane (`/hub`, or the band's **Hub (n)** button) that lists every Claude Code session on this Mac with pilot-light, sorted by what needs you. Groups by rules, never a model: **Needs you** (a permission, a question, or your turn; longest wait first, with the cache countdown), **Stuck** (the same failure 3×, blocked, no tool finishing for 10 min, or a failing subagent), **Paused** (a rate limit, one shared line with the reset time), **Working** (current tool, agent count), **Ready to archive**, **Idle**, and **Ended** (the session ended, or its heartbeat stopped; shown for 24 h or until archived). Each group has a glyph (`! ✗ ⏸ ● ✓ ○ ⨯`) so state never relies on color.
- Session records move to `schemaVersion: 2`: the surface, a 15 s heartbeat, the live state and current tool, what the session waits on, the same-failure streak, a rate-limit stop, the cache clock and the token spend. Every new field is optional, so 0.3.0 records still read (as Idle or Ready to archive). Each session writes only its own record.
- Answer in place: a reply for your turn, a nudge for a stuck session, and the options (or Other) for a question. Answers go to the target session's inbox (`inbox/<session-id>/`) with the tool call they were shown for; a late answer for a question no longer asked is dropped and logged. Question answers depend on engine behavior still to be checked locally (spike S1); every such row also offers **Jump**. A permission row shows the full command and offers **Jump** only: the current mod API can't answer a permission dialog from another session (S2).
- Row actions: **Jump** (the desktop session link, else copied; a CLI session's `claude --resume` command copied), **Details**, **Handoff**, **Snooze** 15m / 1h / until it changes, **Mark done**, **Archive** (the desktop's `archive_session`, with a 10 s Undo). Keys: `1`–`9`, `a`/`b`/`c`, `j`, `i`, `s`, `m`, `x`, `0`.
- The widget (`/hub widget`, desktop): one glance of counts, the top three rows that need you, and the 5h / 7d meters. Desktop sessions without pilot-light show as plain rows.
- Alerts on a session's own change into Stuck, Paused or Ended (and Needs you with `alerts: all`); none while snoozed. `/hub snooze <minutes>` snoozes this session.
- New settings: `hubAtStart`, `alerts`, `stuckFailures`, `stuckMinutes`, `warmWhileWaiting` (keep the cache warm while a session waits on you).

## 0.3.0 — 2026-11-26

- Session tracker: one JSON record per session in pilot-light's data folder (`sessions/YYYY-MM/<id>.json`), written by hooks with no model calls.
- Handoffs move from `$TMPDIR` to the data folder (`handoffs/YYYY-MM/`) and open with a structured header. The status (complete, incomplete, blocked) is judged when a handoff is written; complete work gets a completion summary instead of next steps.
- On-demand handoffs: a `✎ Handoff` band button (hotkey `h`) and `/handoff [focus]`.
- Band chip for the last handoff another session wrote in this project, with a card to Resume, Copy path, Mark done or Dismiss.
- `/where`: where you left off for this folder, `all`, or `<project>`, open work first.
- Replaces the standalone `handoff` plugin, which is retired.

## 0.2.1 — 2026-11-26

- The cache clock survives a restart of Claude: reopening an earlier chat shows the `cache` gauge (time left, or `cold Xm ago`) straight away, and the cold-send check works on the first message. pilot-light remembers the newest 100 sessions' clocks in its own store. A chat from before this version gets an estimate from its transcript's last write, marked `~`.

## 0.2.0 — 2026-11-26

- Cold-cache send check: when you send after the prompt cache has expired and the context is at least the cache tax threshold, pilot-light asks **Send / Cancel** first. Cancel puts your message back in the prompt box. If Handoff mode saved a handoff before expiry, the dialog shows its path.
- Settings (`userConfig`), global or per project: `coldConfirm` (`ask` | `warn` | `off`), `cacheTaxTokens` (default 20000) and `defaultMode` (the mode each session starts in, default `off`).

## 0.1.1 — 2026-11-26

- `ctx` shows from the first load: before any reply reports the real fill, it shows a local `/context` estimate (system prompt, tools, MCP, memory, skills) marked `~`, refreshed every 30 s until the real figure arrives. The estimate is computed locally and sends no requests.

## 0.1.0 — 2026-11-25

- First release: a one-row band with context, 5-hour and 7-day usage, and a prompt-cache countdown, using thin four-cell bars (`▰▰▱▱`) colored green, yellow, orange and red.
- A mode picker (Off, Keep warm, Handoff, Warm → handoff) plus an hours picker for keep-warm (1–8 h, 2½ h by default).
- Handoffs are written in the handoff plugin's format and location, so `/handoff resume latest` picks them up.
- `/pilot` command for status and keyboard control.
