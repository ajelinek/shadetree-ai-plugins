# pilot-light

A one-row band above the Claude Code prompt that shows how much room you have
left. It also helps you keep your prompt cache from going cold while you're
away.

```
ctx 42%  │  5h 63% 2h14m  │  7d 28% 3d4h12m  │  cache 41m [ Keep warm ▾ ] [ 2½h ▾ ] until 4:35  │  [ ✎ Handoff ] [ Hub ]
```

| Gauge | What it shows |
|---|---|
| `ctx` | how full the context window is; before the first reply, a local estimate marked `~` |
| `5h` / `7d` | % of your 5-hour and weekly limits used, with time until each resets, down to the minute (subscriptions only) |
| `cache` | time left before the prompt cache expires, or how long it has been cold |

The numbers turn **green** below 50%, **yellow** at 50%, **orange** at 75%
and **red** at 90%. The cache time turns orange in its last fifth. The resets
show at every width; a narrow terminal only tightens the dividers.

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
| **Handoff** | About 5 minutes before the cache expires, it writes a handoff document from the still-cached conversation to pilot-light's home (see **Your data**). Resume it from the band chip or `/where`. |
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

Settings live in the plugin home's `config.json`
(`~/.shadetree-ai-plugins/pilot-light/config.json`, see **Your data**), the
same file in Claude Code and any other host on this Mac. You don't need to
open it:

- `/pilot settings` lists every setting and its value, and whether
  `config.json` is `missing`, `ok` or `invalid (defaults in use)`. An invalid
  file is never written over: fix or remove it, then set again.
- `/pilot set <setting> <value>` changes one, saves it, and applies it to this
  session (for example `/pilot set alerts all` or `/pilot set stuckMinutes 15`).
  Other sessions pick it up when they next start.

A missing setting takes its default. 0.4.x read these from `pluginConfigs` in
`~/.claude/settings.json`; the first 0.5 start copies those values into
`config.json` once, and settings files are no longer read after that.

| Option | Values | Default | What it does |
|---|---|---|---|
| `coldConfirm` | `ask`, `warn`, `off` | `ask` | `ask` shows the Send/Cancel dialog; `warn` shows a toast and sends; `off` does nothing |
| `cacheTaxTokens` | number | `20000` | Only check cold sends whose context is at least this many tokens |
| `defaultMode` | `off`, `warm`, `handoff`, `both` | `off` | The mode each session starts in |
| `hubAtStart` | `true`, `false` | `false` | Open the hub when a session starts, only where it docks |
| `alerts` | `all`, `stuck-only`, `off` | `stuck-only` | Which hub state changes notify: `all` adds Needs you |
| `stuckFailures` | number | `3` | The same failure this many times in a row means Stuck |
| `stuckMinutes` | number | `10` | Working this long with no tool finishing means Stuck |
| `warmWhileWaiting` | `true`, `false` | `false` | Keep the cache warm while a session waits on you |

## Where you left off

pilot-light keeps a small record of every session, with no model calls: the
folder, project and branch, a title from your first prompt, when it was last
active, the files it edited, and its task count. Handoffs are linked from it.

```
~/.shadetree-ai-plugins/pilot-light/state/sessions/YYYY-MM/<session-id>.json
~/.shadetree-ai-plugins/pilot-light/state/handoffs/YYYY-MM/handoff-YYYYMMDD-HHMMSS-<slug>.md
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

## The hub

`/hub` (or the band's **Hub (n)** button, where n is how many sessions need
you or are stuck) opens a pane listing every Claude Code session on this Mac
that runs pilot-light, sorted by what needs you. It covers the desktop Code
tab and the CLI; Cowork, cloud sessions and other machines are out of scope.

```
Hub · 1 need you · 1 stuck · 1 ready
read 4:35p · 5h 63% ↻6:40p · 7d 28% · most: Auth refresh 34%
! Needs you (1)
1 Migrate staging                          app · 4m
Permission: Bash npm run db:migrate -- --env staging · cache 4m
✗ Stuck (1)
2 Auth refresh                       auth · CLI · 1m
Same failure 4x: npm test auth/refresh
```

| Group | When |
|---|---|
| `⨯` Ended | the session ended, or its heartbeat is over 60 s old; shown for 24 h or until archived |
| `⏸` Paused | a rate limit stopped it; one shared line with the reset time |
| `!` Needs you | it waits on a permission or a question, or it is your turn; longest wait first, with a cache countdown |
| `✗` Stuck | the same failure `stuckFailures` times, blocked, no tool finishing for `stuckMinutes`, or a failing subagent |
| `●` Working | it is working: the current tool and the agent count |
| `✓` Ready to archive | complete with every task done, or marked done |
| `○` Idle | anything else |

The rules run in that order and the first match wins. The pane shows the
groups by what needs you (Needs you, Stuck, Paused, Working, Ready, Idle,
Ended) and leaves out the session it is open in. A snoozed session keeps
its group but drops to a dim **Snoozed** line and never alerts. Status is
never judged by a model.

- **Answer in place.** Press a row's digit (`1`–`9`) to open it: a reply box
  for your turn, a nudge box for a stuck session, and the options
  (`a`/`b`/`c`) or **Other** for a question. The answer goes to that
  session's inbox and its own pilot-light applies it; the row says "Sent.
  Waiting for the session to pick it up" until it does. A permission row
  shows the full command and "Answer it in the session (Jump)": the hub
  can't allow or deny it (see S2 below).
- **Actions:** **Jump** (`j`), **Details** (`i`), **Handoff**, **Snooze**
  (`s` for 15m, 1h, or until it changes), **Mark done** (`m`), **Archive**
  (`x`; the desktop asks to approve, with a 10 s **Undo**). Ready to archive
  has **Archive all**; `0` hides or shows it.
- **Widget:** `/hub widget` on desktop shows counts, the top three rows that
  need you and the 5h / 7d meters; press it to expand the pane.
- **Alerts:** a session notifies on its own change into Stuck, Paused or
  Ended (and Needs you with `alerts: all`).
- **`/hub snooze <minutes>`** snoozes this session.
- On desktop, sessions without pilot-light show as plain rows with Jump.

Each session writes only its own record (now `schemaVersion: 2`, with a 15 s
heartbeat); the hub reads them every 5 s while it is open. A live session's
record changes only through its inbox; an Ended record, or one with no
heartbeat (written by 0.3.0), has no owner to apply it, so the hub writes that
record file directly. A live session's inbox:

```
~/.shadetree-ai-plugins/pilot-light/state/inbox/<session-id>/<ms>-<rand>.json
```

### Still to check locally

These paths are built as designed but depend on engine behavior no test can
show. If one doesn't work, the row still offers **Jump**.

| Spike | Path | What to check |
|---|---|---|
| S1 | Answering a question from the hub | the `AskUserQuestion` dialog in the target closes, and the model gets the hub's answer |
| S2 | Allow / Deny from the hub | **not supported by the current mod API.** `tool.judge` fires only in auto mode, before any dialog shows, and `classic.PermissionRequest` carries no `tool_use_id` and has about 10 s. So a permission row offers Jump only, and a `verdict` message in an inbox is dropped and logged |
| S3 | Jump on desktop | `open <session link>` focuses that session in the app (else the link is copied) |
| S4 | Plain rows, Archive, Undo | `list_sessions`, `archive_session` and `unarchive_session` of `ccd_session_mgmt` answer a mod |

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/pilot-light/` (set
`SHADETREE_AI_PLUGINS_HOME` to move the root), shared by Claude and Codex:

- `config.json` — the settings (`/pilot settings`, `/pilot set`)
- `state/` — `sessions/` (one record per session), `handoffs/`, `inbox/` (hub messages for each session), `hidden.json` (sessions the hub archived) and `clocks.json` (each session's cache clock)

`state/hidden.json` and `state/clocks.json` are shared by all sessions, and
the last session to write one wins. A file that can't be read is never written
over: pilot-light logs it once and leaves it for you to fix or remove.

Uninstalling the plugin keeps this folder. For a clean removal, delete
`~/.shadetree-ai-plugins/pilot-light/`.

Upgrading from 0.4.x, the first start moves `sessions/`, `handoffs/` and `inbox/` from the old plugin data folder (`CLAUDE_PLUGIN_DATA`) and the hidden sessions and cache clocks from Claude's plugin store into `state/`, only where `state/` has none yet.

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
