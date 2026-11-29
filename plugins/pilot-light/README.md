# pilot-light

A band above the Claude Code prompt that shows how much room you have
left. It also helps you keep your prompt cache from going cold while you're
away.

```
ctx 42%  │  5h 63% 2h14m  │  7d 28% 3d4h12m  │  cache 41m [ Keep warm ▾ ] [ 2½h ▾ ] until 4:35  │  [ H ]
↩ 2h · auth-refresh ◐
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
| **Handoff** | About 5 minutes before the cache expires, it writes a handoff document from the still-cached conversation to pilot-light's home (see **Your data**). Resume it from the Handoffs panel. |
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
path, so you can start fresh and resume it from the Handoffs panel instead. Slash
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
  session (for example `/pilot set coldConfirm warn`).
  Other sessions pick it up when they next start.

A missing setting takes its default.

| Option | Values | Default | What it does |
|---|---|---|---|
| `coldConfirm` | `ask`, `warn`, `off` | `ask` | `ask` shows the Send/Cancel dialog; `warn` shows a toast and sends; `off` does nothing |
| `cacheTaxTokens` | number | `20000` | Only check cold sends whose context is at least this many tokens |
| `defaultMode` | `off`, `warm`, `handoff`, `both` | `off` | The mode each session starts in |
| `limitHandoff` | number, 0–100 | `98` | Write a handoff when the 5-hour or 7-day limit reaches this % used; `0` turns it off |

## Handoffs

A handoff is a Markdown document a fresh session can pick up from: the goal,
what's in flight, the decisions made, and the next step. Write one now with
**✎ Write handoff** in the panel or **`/handoff [focus]`**, or let Handoff mode
write one before the cache expires. Nothing is written on `/clear` or when a
session ends.

### Near a usage limit

On a subscription, when the 5-hour or 7-day limit reaches **98% used**
(`limitHandoff`), pilot-light writes a handoff on its own, whatever the mode,
so the work can pick up in a fresh session after the limit resets. A toast
gives its path. It is written when the turn ends, since a handoff can't be
forked while a reply is still streaming; at most one per session for each
5-hour or 7-day window, even across a restart. `claude -p` runs never write
one. Set `/pilot set limitHandoff 0` to turn it off, or pick another
percentage: leave room, since a turn that reaches 100% stops before the
handoff can be written.

```
~/.shadetree-ai-plugins/pilot-light/state/handoffs/YYYY-MM/handoff-YYYYMMDD-HHMMSS-<slug>.md
```

Each handoff opens with a short header the model writes (`slug`, `status`,
`reason`, `goal`, `lastStep`, `nextStep`, `open`, `files`), and pilot-light
adds where it came from: `cwd`, `project`, `branch`, `sessionId`, `writtenAt`
and `trigger` (`expiry`, `asked` or `limit`). The status (complete, incomplete or
blocked) is judged from the conversation and the task list. When the work is
complete, the document is a completion summary instead of next steps.

### The Handoffs panel

**H** on the band (hotkey `h` after `ctrl+x tab`), or `/handoffs`, opens it:

```
Handoffs · ~/code/app and below · 3
[ This folder ] [ All handoffs ] [ ✎ Write handoff ]
1: ◐ Auth refresh                                    . · 2h
       next: Wire rotation into the refresh middleware
2: ✓ Checkout page copy                           web/ · 1d
       done: Tighten checkout copy
3: ◐ Auth refresh (older snapshot)                   . · 5h
       next: Add the token family table
```

- **This folder**, where every open starts, lists handoffs written from the
  current folder and everything under it, newest first. **All handoffs**
  (`a`, or `/handoffs all`) adds other folders, older snapshots of the same
  session, and files with no `cwd` (shown as *folder unknown*).
- Press a row (`1`–`9`) to read the whole document, rendered as Markdown in
  the panel, its header as a yaml block. **← Back** (`b`) returns to the list.
- **Resume** (`r`) picks up that snapshot in this session, even when a newer
  one exists. **Copy path** (`c`) copies the file's path. **Delete** (`d`)
  removes the file at once: it doesn't go to the Trash and can't be undone.
- **The band chip** (`↩ 2h · auth-refresh ◐`), on the band's second line, shows
  the newest handoff another session wrote under this folder, and opens it
  straight in the panel. It stops showing one you resumed here, and the line
  goes away when there's no handoff to show.

The files are plain Markdown with a frontmatter header, so you can grep or
query them later.

## Your data

Everything this plugin keeps is in its folder under the ShadeTree root,
`~/.shadetree-ai-plugins/pilot-light/`:

- `config.json` — the settings (`/pilot settings`, `/pilot set`)
- `state/` — `handoffs/` (one file per handoff) and `clocks.json` (each session's cache clock)

`state/clocks.json` is shared by all sessions, and the last session to write
it wins. A file that can't be read is never written
over: pilot-light logs it once and leaves it for you to fix or remove.

The folder stays when you uninstall the plugin; delete it to remove your data.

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
