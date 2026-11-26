# pilot-light

A one-row band above the Claude Code prompt that shows how much room you have
left. It also helps you keep your prompt cache from going cold while you're
away.

```
ctx ▰▰▱▱ 42%  5h ▰▰▰▱ 63% ↻2h14m  7d ▰▱▱▱ 28% ↻3d4h  cache ▰▰▰▱ 41m   [ Keep warm ▾ ] [ 2½h ▾ ]  until 4:35
```

| Gauge | What it shows |
|---|---|
| `ctx` | how full the context window is |
| `5h` / `7d` | % of your 5-hour and weekly limits used, with time until each resets (subscriptions only) |
| `cache` | time left before the prompt cache expires, or how long it has been cold |

The bars and numbers turn **green** below 50%, **yellow** at 50%, **orange**
at 75% and **red** at 90%. The cache bar drains as time runs out and turns
orange in its last fifth.

## The mode picker

The dropdown at the end of the band decides what happens when the cache is
about to expire. Every session starts at **Off**, so nothing spends tokens
unless you pick a mode.

| Mode | What it does |
|---|---|
| **Off** | Nothing. |
| **Keep warm** | About 5 minutes before the cache expires, it sends a tiny hidden request ("reply: ok") over your conversation. That renews the cache for another hour. A second dropdown sets how long to keep this up, from 1h to 8h, with 2½h as the default. |
| **Handoff** | About 5 minutes before the cache expires, it writes a handoff document from the still-cached conversation to `$TMPDIR/handoff-YYYYMMDD-HHMMSS-<slug>.md`. Resume it later with `/handoff resume latest` from the **handoff** plugin. |
| **Warm → handoff** | Keeps the cache warm for the chosen hours, then writes the handoff before letting it go. |

The same controls are on the prompt: `/pilot off | warm [hours] | handoff |
both [hours]`. `/pilot` on its own shows the status, with pings sent, tokens
read and written, and the last handoff path.

Keep-warm turns itself off, with a notice, when:
- the time runs out;
- a ping misses the cache;
- two pings in a row fail;
- the 5-hour limit reaches 95%.

## Why bother

On a Claude subscription, Claude Code caches the main conversation for
**1 hour**. Each request that reads the cache restarts that hour. Once it
lapses, your next message rewrites the whole context to the cache at about
**2× the input price**, while a cache read costs **0.05–0.1×**. One keep-warm
ping costs roughly 1/20–1/40 of the cold rewrite it prevents. A handoff
written just before expiry is the cheapest moment to summarize a long
session.

## Needs the 1-hour cache

API-key, Bedrock, Vertex and Foundry sessions, and subscriptions running on
usage credits, get a **5-minute** cache. Pinging that often isn't worth it,
so keep-warm refuses on a 5-minute cache and asks you to add this to your
settings:

```json
{ "promptCacheTtl": "1h" }
```

Claude Code can also compact a long idle session on its own. pilot-light's
handoff only writes a file and never touches the transcript, so the two
don't conflict. Set `"idleCompaction": false` if you'd rather keep only the
handoff.

All token counts come from Claude Code itself. Any cost figure is an
estimate, not your bill. Nothing leaves your machine except the keep-warm
and handoff requests, which go through your own Claude session.

## Install

```bash
claude plugin marketplace add ajelinek/shadetree-ai-plugins
```

```bash
claude plugin install pilot-light@shadetree-ai-plugins
```

Requires a Claude Code build with hooks modules (mods), 2.1.327 or later.
