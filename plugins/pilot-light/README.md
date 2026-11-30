# pilot-light

A band above the Claude Code prompt that shows how much room you have
left. It also helps you keep your prompt cache from going cold while you're
away.

```
[ ✎ H ]  │  ctx 42%  │  5h 63% 2h14m  │  7d 28% 3d4h12m  │  cache 41m [ Keep warm ▾ ] [ 2½h ▾ ] until 4:35
↩ 2h · auth-refresh 🚧
```

| Gauge | What it shows |
|---|---|
| `✎ H` | writes a handoff now (first on the band, so `ctrl+x tab` lands on it; then `h` or Enter); shows `✎ H…` while it writes |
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

**Cancel** holds the message back and puts it back in the prompt box. Slash
commands, prompts sent by automation, `-p` runs and messages sent while a turn
is running are never held back. Closing the dialog counts as Cancel.

If a handoff of this conversation was saved since its last reply (Handoff mode
before the cache expired, `/handoff`, **✎ H** on the band, the panel's **✎ Write**, or near a usage
limit), the question shows its path and offers a third choice:

```
❯ Fresh from handoff
  Send
  Cancel
```

**Fresh from handoff** runs `/clear`, then resumes the handoff in the new
conversation with your message after it, so nothing you typed is lost and
the big context is never re-cached. It works the same from a phone. With
`coldConfirm: warn` the toast names the handoff and `/handoffs resume latest`.

## Settings

Settings live in `~/.shadetree-ai-plugins/pilot-light/config.json` (see
**Your data**; `/pilot settings` prints the path). You don't need to open it:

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
**✎ H** on the band, **✎ Write handoff** in the panel or **`/handoff [focus]`**, or let Handoff mode
write one before the cache expires. Nothing is written on `/clear` or when a
session ends.

**✎ H** toasts `writing a handoff…` as it starts and the saved path when it is
done. Every handoff leaves a dim line in the transcript with its path (`/handoff`'s
own output says the same), so the chat shows it was written even when you open
it later from your phone:

```
✎ pilot-light: handoff saved (before cache expiry), status incomplete: <path> — /handoffs lists it; /handoffs resume latest picks it up in a fresh session.
```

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

`/handoffs`, or the band chip when another session wrote one, opens it.
Docked beside the transcript it asks for 64 columns, and each handoff is a
card: its title (wrapped, never cut), where and when it came from, and its
next step, done summary or blocked reason.

```
Handoffs · 3 of 3                            ✕
~/code/app + subfolders
[ This 2 ] [ +Sub 3 ] [ All 5 ]
[ Find ] [ ✎ Write ] [ Help ]
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
1: 🚧 Auth refresh
   . · main · 2h ago · asked
   next: Wire rotation into the refresh middleware
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
2: ✅ Checkout page copy
   web/ · main · 1d ago
   done: Tighten checkout copy
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
3: 🚧 Auth refresh
   . · main · 5h ago · cache · older
   next: Add the token family table
```

| Key | In the list |
|---|---|
| `1`–`9` | open that row |
| `t` / `s` / `a` | **This folder** only / this folder **+ Subfolders** (where every open starts) / **All** folders, including files with no `cwd` (*folder unknown*) |
| `f` | **Find**: filters as you type; every word must appear in the title, goal, next step, reason, folder, branch or project, or be its status or tag (`blocked`, `limit`). Enter keeps the filter and gives the keys back |
| `x` | clear the find |
| `w` | write a handoff now |
| `h` | help: every key, status icon and tag |
| `q` or Escape | close the panel |

`/handoffs [here|sub|all] [words]` opens it on that scope and search, for
example `/handoffs all oauth`.

### Without the panel: phone, web, or a narrow terminal

The panel draws only in the terminal and the desktop app. Elsewhere, the
handoffs come back as text in the transcript:

- **`/handoffs` sent from a phone or the web** (Remote Control) lists the handoffs
  as numbered text (status, title, where and when, next step, path) instead of
  opening the panel, then asks which of the newest three to resume. Tap one and
  it clears the chat and resumes that handoff in the fresh conversation; **Not
  now** leaves it.
- **`/handoffs list [here|sub|all] [words]`** prints the same list anywhere.
- **`/handoffs resume <n>`** clears and resumes row *n* of the last list
  (`latest`, or no number, is the newest in this folder and below).
- When the terminal can't show the panel, `/handoffs` prints the list too.

The panel's own **Resume** (`r`) still picks a handoff up in this session
without clearing.

Statuses: ✅ complete, 🚧 incomplete (has a next step), ⛔ blocked (the reason
shows), ❔ unknown. Tags: `cache` (written before the prompt cache expired),
`asked` (on request), `limit` (near a usage limit), `older` (its session wrote
a newer snapshot).

- Press a row to read the whole document, rendered as Markdown, with its goal,
  next step and reason on labelled lines (the yaml header shows from 72
  columns). **← Back** (`b`) returns to the list; **◂ Prev** / **Next ▸**
  (`p` / `n`) step through the list as filtered.
- **Resume** (`r`) picks up that snapshot in this session, even when a newer
  one exists. **Copy path** (`c`) copies the file's path. **Delete** (`d`)
  removes the file at once and shows the next one: it doesn't go to the Trash
  and can't be undone.
- **The band chip** (`↩ 2h · auth-refresh 🚧`), on the band's second line, shows
  the newest handoff another session wrote under this folder, and opens it
  straight in the panel. It stops showing one you resumed here, and the line
  goes away when there's no handoff to show.

The files are plain Markdown with a frontmatter header, so you can grep or
query them later.

## Your data

Everything this plugin keeps is in `~/.shadetree-ai-plugins/pilot-light/`,
the folder every ShadeTree plugin shares, so every install of pilot-light
(marketplace, dev, synced) sees the same handoffs and the
[storage](../storage) plugin's `storage_*` tools can read them too
(`/pilot settings` prints the path; `SHADETREE_AI_PLUGINS_HOME` moves the
root):

- `config.json` — the settings (`/pilot settings`, `/pilot set`)
- `state/` — `handoffs/` (one file per handoff) and `clocks.json` (each session's cache clock)

`state/clocks.json` is shared by all sessions, and the last session to write
it wins. A file that can't be read is never written
over: pilot-light logs it once and leaves it for you to fix or remove.

Uninstalling the plugin leaves the folder in place; delete
`~/.shadetree-ai-plugins/pilot-light/` to remove your data.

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
