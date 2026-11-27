# pilot-light

A one-row band above the Claude Code prompt that shows how much room you have
left. It also helps you keep your prompt cache from going cold while you're
away.

```
ctx ▰▰▱▱ 42%  5h ▰▰▰▱ 63% ↻2h14m  7d ▰▱▱▱ 28% ↻3d4h  cache ▰▰▰▱ 41m   [ Keep warm ▾ ] [ 2½h ▾ ]  until 4:35
```

| Gauge | What it shows |
|---|---|
| `ctx` | how full the context window is; before the first reply, a local estimate marked `~` |
| `5h` / `7d` | % of your 5-hour and weekly limits used, with time until each resets (subscriptions only) |
| `cache` | time left before the prompt cache expires, or how long it has been cold |

The bars and numbers turn **green** below 50%, **yellow** at 50%, **orange**
at 75% and **red** at 90%. The cache bar drains as time runs out and turns
orange in its last fifth.

The cache clock is remembered across restarts of Claude, so reopening an
earlier chat still shows the cache gauge and the cold-send check works on
your first message. For a chat from before version 0.2.1, it is estimated
from when the transcript was last written and marked `~`.

## The mode picker

The dropdown at the end of the band decides what happens when the cache is
about to expire. Every session starts at **Off**, so nothing spends tokens
unless you pick a mode. The `defaultMode` setting changes that.

| Mode | What it does |
|---|---|
| **Off** | Nothing. |
| **Keep warm** | About 5 minutes before the cache expires, it sends a tiny hidden request ("reply: ok") over your conversation. That renews the cache for another hour. A second dropdown sets how long to keep this up, from 1h to 8h, with 2½h as the default. |
| **Handoff** | About 5 minutes before the cache expires, it writes a handoff document from the still-cached conversation to pilot-light's data folder (see **Where you left off**). Resume it from the band chip or `/where`. |
| **Warm → handoff** | Keeps the cache warm for the chosen hours, then writes the handoff before letting it go. |

The same controls are on the prompt: `/pilot off | warm [hours] | handoff |
both [hours]`. `/pilot` on its own shows the status, with pings sent, tokens
read and written, and the last handoff path.

Keep-warm turns itself off, with a notice, when:
- the time runs out;
- a ping misses the cache;
- two pings in a row fail;
- the 5-hour limit reaches 95%.

## Sending on a cold cache

If you send a message after the cache has expired, the whole context gets
re-cached at about 2× the input price. When that context is at least the
**cache tax threshold** (20k tokens by default), pilot-light asks first:

```
The prompt cache expired 23m ago. Sending re-caches ~84k tokens at about 2×
the input price (a warm send is ~0.1×, estimate). Send anyway?
❯ Send
  Cancel
```

**Cancel** holds the message back and puts it back in the prompt box. If
Handoff mode saved a handoff before the cache expired, the question shows its
path, so you can start fresh and resume it from the band chip or `/where` instead. Slash
commands, prompts sent by automation, `-p` runs and messages sent while a turn
is running are never held back. Closing the dialog counts as Cancel.

## Settings

Set these in any Claude Code settings file under `pluginConfigs`:

| File | Scope |
|---|---|
| `~/.claude/settings.json` | global |
| `.claude/settings.json` | project, shared with the repo |
| `.claude/settings.local.json` | project, just you |

Later files win: local over project over global.

```json
{
  "pluginConfigs": {
    "pilot-light": {
      "options": {
        "coldConfirm": "ask",
        "cacheTaxTokens": 20000,
        "defaultMode": "off"
      }
    }
  }
}
```

| Option | Values | Default | What it does |
|---|---|---|---|
| `coldConfirm` | `ask`, `warn`, `off` | `ask` | `ask` shows the Send/Cancel dialog; `warn` shows a toast and sends; `off` does nothing |
| `cacheTaxTokens` | number | `20000` | Only check cold sends whose context is at least this many tokens |
| `defaultMode` | `off`, `warm`, `handoff`, `both` | `off` | The mode each session starts in |

The same options appear as rows in `/config`. Changing one reloads the plugin.

## Where you left off

pilot-light keeps a small record of every session, with no model calls: the
folder, project and branch, a title from your first prompt, when it was last
active, the files it edited, and its task count. Handoffs are linked from it.

```
${CLAUDE_PLUGIN_DATA}/sessions/YYYY-MM/<session-id>.json
${CLAUDE_PLUGIN_DATA}/handoffs/YYYY-MM/handoff-YYYYMMDD-HHMMSS-<slug>.md
```

- **Band chip:** `↩ 2h · auth-flow ◐ 3/5` shows the last handoff another
  session in this project wrote. Press it for the goal, last step, next step
  and open items, with **Resume**, **Copy path**, **Mark done**, **Dismiss**
  and **All sessions**.
- **`✎ Handoff`** (hotkey `h` after `ctrl+x tab`) or **`/handoff [focus]`**
  writes a handoff now, without ending the session. Nothing is written on
  `/clear` or when a session ends.
- Each handoff opens with a short header (`status`, `reason`, `goal`,
  `lastStep`, `nextStep`, `open`, `files`). The status (complete, incomplete
  or blocked) is judged from the conversation and the task list. When the
  work is complete, the document is a completion summary instead of next
  steps.
- **`/where`** shows where you left off for this folder and everything under
  it; `/where all` covers every project and `/where <project>` one by name.
  Open work comes first, then a few recent sessions, for the last 30 days
  (`--all-time`, `--done` widen it). Rows with a handoff have **Resume**.

The files are plain JSON, so you can query them later, for example with
DuckDB: `select * from read_json('sessions/*/*.json')`.

This replaces the standalone **handoff** plugin.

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
