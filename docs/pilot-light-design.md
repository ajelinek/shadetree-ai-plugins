# pilot-light — plan & design (draft 2)

> **Superseded in 0.6.0:** the hub, `/where`, session records and the inbox were removed; handoffs now stamp their own folder and session, and the Handoffs panel lists them. See [F001](../plugins/pilot-light/F001-handoffs-panel.md).

> **Later versions:** [0.3.0 — session tracker and handoffs](pilot-light-0.3.0-design.md) ·
> [0.4.0 — the hub](pilot-light-0.4.0-hub-design.md). This file covers the
> original band and cache modes (0.1–0.2).
>
> **Storage since 0.9.0:** everything is in `~/.shadetree-ai-plugins/pilot-light/` (`$SHADETREE_AI_PLUGINS_HOME/pilot-light` when set; paths below written as `${CLAUDE_PLUGIN_DATA}` mean this folder) — records, handoffs, inbox and hub state in `state/`, settings in `config.json` via `/pilot set` (no `userConfig` or `$.store`). See the [README](../plugins/pilot-light/README.md#your-data).

*Working name. See §1 for the shortlist.*

A small band above the prompt with four gauges (**context, 5-hour, 7-day,
cache**) and one choice for when the cache is about to go cold: **keep it
warm**, **hand off**, or **both**. It's a simpler take on `ribbon` (display),
`cache-keeper`/`cache-tax` (keep-warm), and `auto-handoff`/`idle-compact`
(act before expiry). There's no art, no price tables, and no cold-send guard.

## 1. Name shortlist

| Name | Why |
|---|---|
| **pilot-light** ⭐ | the small flame that keeps the furnace ready to fire |
| **thermos** | keeps things warm for hours |
| **hearth** | the warm spot you come back to |
| **ember** | still glowing while you're away |
| **toasty** | what your cache is, until it isn't |
| **slow-cooker** | set it, walk away for a few hours |
| **dashlight** | dashboard warning lights for your limits |
| **fuel-gauge** | how much tank is left |

## 2. What the research says (official docs, read 2026-11-25)

Sources: the platform prompt-caching page and Claude Code's `prompt-caching`
and `costs` pages.

- **TTL in Claude Code:** the main conversation gets **1 hour** on a Claude
  subscription *within included usage*. It gets **5 minutes** on usage
  credits (including a subscription that has gone over its limit), on an API
  key, and on Bedrock, Vertex or Foundry. Subagents, forks and compaction
  default to 5 minutes. You can override this with `promptCacheTtl` /
  `subagentPromptCacheTtl` (settings), `CLAUDE_CODE_PROMPT_CACHE_TTL`,
  `ENABLE_PROMPT_CACHING_1H`, or `FORCE_PROMPT_CACHING_5M`.
- **Reads refresh the timer.** The lifetime counts from the *start* of the
  request that reads or writes the entry.
- **Price of going cold:** a 1 h cache *write* is 2× base input. A *read* is
  0.05× on Opus/Sonnet 5.5 (0.1× on most others). So one keep-warm ping costs
  about 1/40 of the cold rewrite it prevents.
- **Claude Code has no built-in keep-warm.** The only documented lever is the
  TTL. The API docs suggest re-sending ("pre-warm") before expiry.
- **Native idle compaction exists:** on the 1 h TTL, Claude Code can compact
  an idle conversation itself (`idleCompaction`, v2.1.290+). The mod must not
  fight it (see §5).

**Design consequences:**
1. Read the TTL from each request (`lastRequest.cacheTtl`), never assume it.
2. Keep-warm is aimed at **1 h** caches. On a 5 m cache it would ping every
   ~4 min, so instead the band shows a one-time hint to set
   `"promptCacheTtl": "1h"`.
3. **Risk to verify first:** a fork sits in the "everything else" 5 m bucket.
   The docs don't say whether a 5 m-bucket request that *reads* a 1 h entry
   restarts that entry's full hour. cache-keeper's working 1 h pings suggest
   it does. The build's first spike measures it (§7). If it doesn't, the mod
   tells you to set `"subagentPromptCacheTtl": "1h"`.

## 3. The band

**One row.** Each gauge is a label, a thin 4-cell bar (`▰▰▱▱`, one cell per 25%), and a
value. Bar and value share one color. The row ends with the **mode picker**,
a `Select` that works on every surface, keyboard-focusable in the terminal.

```
ctx ▰▰▱▱ 42%   5h ▰▰▰▱ 63% ↻2h   7d ▰▱▱▱ 28% ↻3d   cache ▰▰▰▱ 41m   [ Off ▾ ]
```

Picking a mode shows a second picker, only for the modes that need hours, and
a plain "until" time:

```
… cache ▰▰▰▱ 41m   [ Keep warm ▾ ] [ 2½h ▾ ]  until 4:35
… cache ▰▰▰▱ 41m   [ Handoff ▾ ]  at 2:55
… cache ▰▰▰▱ 41m   [ Warm → handoff ▾ ] [ 2½h ▾ ]  handoff 4:35
… cache ▱▱▱▱ cold  [ Handoff ▾ ]  ✎ saved
```

| Picker | Options | Default |
|---|---|---|
| mode | Off · Keep warm · Handoff · Warm → handoff | Off |
| hours (Keep warm, Warm → handoff only) | 1h · 2h · 2½h · 3h · 4h · 6h · 8h | 2½h |

- **"until 4:35"** is the clock time keep-warm stops. **"at 2:55"** is when
  the handoff will be written. A wall-clock time replaces the old `warm 2h05m`
  countdown, which was unclear.
- Changing the hours restarts the window from now. Picking **Off** cancels
  any pending timer immediately.
- `/pilot <mode> [hours]` does the same from the prompt, for keyboard or
  scripted use. The picker reflects it.

| Used | Color |
|---|---|
| 0–49% | green |
| 50–74% | yellow |
| 75–89% | orange |
| ≥ 90% | red (bold) |

- **ctx / 5h / 7d**: **% used**, filled cells = used. `↻` is time to reset.
- **cache**: bar = **time left** (full when just refreshed, draining to
  empty). Green while warm, orange in the last 20% of TTL, then `cold 12m
  ago` in dim red with an empty bar.
- **Narrow (< 90 cols)**: drop the bars and `↻` times first
  (`ctx 42% · 5h 63% · 7d 28% · cache 41m [Off ▾]`). The pickers always stay.
- A segment with no data is hidden, not zeroed. `5h`/`7d` are hidden off a
  subscription. `cache` is hidden before the first reply.
- Redraws every 30 s and whenever a reading changes.

## 4. Data flow

```
session.measure ─────────────► usage  {ctx, five_hour, seven_day}
turn.step (main thread only) ─► cache  {at, ttlMs}   ← also seeded at session.start (resume)
$.clock.every(30s) ───────────► tick
mode + hours pickers, /pilot ─► mode   {kind, hours, until, pings, lastResult}
                                  │
ui.render AbovePrompt ◄───────────┘
```

## 5. When the cache is about to expire: the three modes

Chosen with the band's mode picker (§3), or `/pilot <mode> [hours]`, with
`/pilot` alone showing status. Every session starts at **Off**, so nothing
spends tokens unless you pick a mode.

### warm — keep the cache alive

- **Duration:** the hours picker, 2½ h by default.
- **Ping:** `$.model.fork({ prompt: "No tools. Reply with the single word: ok.
  Answer immediately." })` with **no `effort`**, so it reads the main
  thread's cached prefix. The reply is discarded. Nothing is added to the
  transcript.
- **Timing:** one `$.clock.after` per cycle at `lastRequest.at + TTL − 5 min`.
  On a 1 h cache that's 2–3 pings for a 2½ h window. A successful ping, or
  any real turn, resets the clock and re-arms the timer.
- **Stops by itself** (with a toast saying why):
  - The time runs out. In `both` mode it hands off at that point.
  - A ping **missed** (`cache_read` ≈ 0, or `cache_creation` > 10% of
    `cache_read`). The cache was already lost, so stop paying.
  - Two failed pings in a row, or `nothing-to-fork`.
  - 5 h usage reaches ≥ 95%.
  - The TTL is 5 m (shows the `promptCacheTtl` hint instead).
- A ping that's due mid-turn is skipped. The turn keeps the cache warm itself.

### handoff — write a handoff before the cache dies

The reason to do this instead of letting it go cold: at minute ~55 the whole
conversation can still be **read cheaply from cache**. A handoff written then
costs one cache read plus the output. After expiry, the same summary costs a
full 2× rewrite.

- **How:** one `$.model.fork` at `TTL − 5 min`, with the **handoff skill's
  own create rules** as its prompt: purpose, in-flight work and why,
  decisions, next step, Suggested skills, reference-don't-copy, redact
  secrets, mark unverified claims. The mod writes the reply with `$.fs.write`
  to `$TMPDIR/handoff-YYYYMMDD-HHMMSS-<slug>.md`, which is the same name
  pattern the skill uses (0.1–0.2 only; 0.3.0 moved handoffs into the
  plugin's own folder).
- **Result (0.1–0.2 only):** `/handoff list` and `/handoff resume latest` from the existing
  **handoff** plugin pick it up unchanged. The mod reuses the skill's format
  and storage. It doesn't depend on the plugin being installed to *write*
  one, only to resume.
- **Why not `$.prompt.submit("/handoff")`?** It would run a real turn in the
  main thread, with tools and a transcript entry, which also refreshes the
  cache and defeats the point. The fork is tool-less, invisible, and cheaper.
  (The skill is also `disable-model-invocation`, so the model can't call it.)
- **Fits with native idle compaction:** the handoff fires at minute ~55,
  before Claude Code would compact. It writes a file and never touches the
  transcript, so the two don't conflict. If you want only the handoff, the
  README notes `idleCompaction: false`.
- After writing: a toast with the path, and the band shows `✎ saved`. It runs
  once per idle stretch. Any new turn re-arms it.

### both — warm, then hand off

Keep warm for the window. When the window ends, write the handoff from the
still-warm cache instead of letting it go cold. This is the "I'm stepping
away for the afternoon" setting.

### Cost visibility

`/pilot` (status) lists the pings sent, the tokens read and written, and any
handoff path. Token counts come from each fork's `usage`. Any dollar figure is
labeled an estimate.

## 6. Out of scope

Price tables, cold-send guard, art/images, multi-line wrap layouts, cross-
session persistence (mode and timers are per session), and auto-arming.

## 7. Build plan

1. **Spike (first):** a throwaway mod that forks once on a 1 h session and
   logs `usage` and `cacheTtl`. Then a second fork ~58 min later checks that
   the first fork kept the 1 h entry alive. This settles the §2 risk before
   anything else is built.
2. Band only: `format.ts` (colors, bars, durations) and the `AbovePrompt`
   render. Check it on terminal and desktop.
3. Cache clock from `turn.step` / `lastRequest`, plus resume seeding.
4. `warm` scheduler and stop rules, tested with the mocked clock.
5. `handoff` fork, slug, write to `$TMPDIR`. Verify `/handoff resume latest`
   reads it. (0.1–0.2 only; superseded in 0.3.0.)
6. `both`, the mode and hours pickers, and the `/pilot` command.
7. Run `claude plugin validate`, `tsc`, and `claude plugin test` on terminal +
   desktop. Then copy into `plugins/<name>/`, add the marketplace entry, the
   root `pyproject.toml` exclude, and a short "mod" anatomy note in
   `CLAUDE.md`. Add README + CHANGELOG.

## 8. Files

```
plugins/<name>/
  .claude-plugin/plugin.json   name, version, description, types
  hooks/hooks.json             { "modules": ["./register.tsx"] }
  hooks/register.tsx           wiring: session.start, session.measure, turn.step,
                               turn.complete, command.run, ui.render
  hooks/format.ts              colors, bar meter, durations
  hooks/pilot.ts               scheduler, ping, handoff fork, stop rules
  hooks/handoff-prompt.ts      handoff create rules (mirrors plugins/handoff SKILL.md)
  types/index.d.ts             PluginState contract
  hooks/register.test.tsx      render, thresholds, TTL math, each mode + stop rule
  README.md, CHANGELOG.md
```
