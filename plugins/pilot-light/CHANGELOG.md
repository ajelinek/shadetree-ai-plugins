# Changelog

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
