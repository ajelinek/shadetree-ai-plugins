# pilot-light

A band above the Claude Code prompt that shows how much room you have left: context, your 5-hour and weekly limits, and the prompt-cache clock. It can keep the cache warm while you are away, or save a handoff so a fresh session picks up where you left off.

![The pilot-light band above the Claude Code prompt](images/pilot-light-band.png)

## Why it matters

On a Claude subscription, Claude Code caches the conversation for **1 hour**, and each request that reads the cache restarts that hour. Once it lapses, your next message rewrites the whole context to the cache at about **2× the input price**, while a cache read costs **0.05–0.1×**. One keep-warm ping costs roughly 1/20 to 1/40 of the cold rewrite it prevents. A handoff written just before expiry is the cheapest moment to summarize a long session.

## Install

In Claude Code:

```
/plugin marketplace add ajelinek/shadetree-ai-plugins
/plugin install pilot-light@shadetree-ai-plugins
```

**Requirements:** Claude Code 2.1.327 or later with mods (hooks modules). Keep-warm needs the 1-hour cache (see [Needs the 1-hour cache](#needs-the-1-hour-cache)).

## The band

| Gauge | What it shows |
|---|---|
| `✎ H` | Writes a handoff now. It is first on the band, so `ctrl+x tab` lands on it; then `h` or Enter. Shows `✎ H…` while it writes. |
| `ctx` | How full the context window is. Before the first reply, a local estimate marked `~`. |
| `5h` / `7d` | % of your 5-hour and weekly limits used, with time until each resets (subscriptions only). |
| mode | The mode picker, the hours picker while keeping warm, and a gray time: when keep-warm stops, or when the handoff will be written. |
| activity | In green, what pilot-light last did while you were away: `♨ warmed 10:42` after a keep-warm ping renewed the cache, `✎ saved 10:47` once a handoff covers the conversation. It clears at your next reply. |
| `cache` | Time left before the prompt cache expires, or how long it has been cold. |

The numbers turn **green** below 50%, **yellow** at 50%, **orange** at 75% and **red** at 90%. The cache time turns orange in its last fifth.

The band shows as much as fits on one line, and gives up detail one piece at a time as the window narrows, for example with the Handoffs panel open:

```
[ ✎ H ]  │  ctx 8%  │  5h 10% 4h28m  │  7d 44% 3d14h48m  │  cache 53m  Both ▾  2½h ▾  12:00
[ ✎ H ] │ ctx 8% │ 5h 10% 4h28m │ 7d 44% 3d+ │ 53m Both ▾ 2½h ▾ 12:00
[ ✎ H ] │ ctx 8% │ 5h 10% │ 7d 44% │ 53m Both ▾
[ ✎ H ] │ 8% │ 10% │ 44% │ 53m Both ▾
```

In order it narrows the dividers, shortens the 7d reset to whole days (`3d+`, to the minute again in its last day), drops the `cache` label, then the mode's time, the reset times, the hours picker, and the `ctx` / `5h` / `7d` labels. `/pilot` still shows everything, and `/pilot both 3` sets the hours with the picker hidden. Only when even the shortest line doesn't fit do pieces wrap, each one whole.

The cache clock survives a restart of Claude, so reopening an earlier chat still shows it, and the cold-send check works on your first message.

## Pick what happens when the cache is about to expire

The dropdown at the end of the band picks a mode. Every session starts at **Off**, so nothing spends tokens unless you choose. The `defaultMode` setting changes that.

| Mode | What it does |
|---|---|
| **Off** | Nothing. |
| **Keep warm** | About 5 minutes before the cache expires, it sends a tiny hidden request ("reply: ok") over your conversation, which renews the cache for another hour. A second dropdown sets how long to keep this up, from 1h to 8h (2½h by default). |
| **Handoff** | After the conversation sits idle for 10 minutes, it writes a handoff from the still-cached conversation, and if that is turned off, about 5 minutes before the cache expires. Resume it from the Handoffs panel. |
| **Both** | Keeps the cache warm for the chosen hours, then writes the handoff before letting it go. |

Writing a handoff never changes the mode. Once one is saved for an idle stretch, the band shows `✎ saved` with its time and nothing more is written until your next reply. With **Both**, that reply also starts the keep-warm hours again.

You can also type `/pilot off | warm [hours] | handoff | both [hours]`. `/pilot` on its own shows the status: pings sent, tokens read and written, and the last handoff path.

Keep-warm turns itself off, with a notice, when the time runs out, a ping misses the cache, two pings in a row fail, or the 5-hour limit reaches 95%.

## Sending on a cold cache

If the cache has expired and the context is at least 20k tokens (`cacheTaxTokens`), pilot-light asks before sending:

```
The prompt cache expired 23m ago. Sending re-caches ~84k tokens at about 2×
the input price (a warm send is ~0.1×, estimate). Send anyway?
❯ Send
  Cancel
```

**Cancel** holds the message back and puts it in the prompt box again. Closing the dialog counts as Cancel. Slash commands, automated prompts, `-p` runs and messages sent while a turn is running are never held back.

If a handoff of this conversation was saved since its last reply, the dialog also offers **Fresh from handoff**. It runs `/clear`, then resumes the handoff in the new conversation with your message after it. Nothing you typed is lost and the big context is never re-cached. It works the same from a phone.

## Handoffs

A handoff is a Markdown file a fresh session can pick up from: the goal, what is in flight, the decisions made and the next step. When the work is done, it is a completion summary instead.

Write one with **✎ H** on the band, **✎ Write** in the panel, or `/handoff [focus]`, or just ask Claude to write one (it calls pilot-light's `write_handoff` tool), or let Handoff mode write one for you.

**While idle.** In Handoff and Both modes, a handoff is written once the conversation has sat idle for **10 minutes** (`idleHandoffMinutes`). The cache is still warm then, so it costs little, and a Mac that goes to sleep overnight still leaves one behind. If the Mac sleeps before the wait is up, nothing is written, so keep the wait shorter than its sleep timer (System Settings → Battery, or `pmset -g`). `/pilot set idleHandoffMinutes 0` turns it off, leaving only the handoff before expiry. A conversation's automatic handoffs are versions of one handoff: each idle or expiry handoff counts up (`v2`, `v3`), the list shows them as one row, and the newest five are kept on disk. A handoff you ask for is separate: it is never a version, never removed, and the automatic one is still written after it. Handoffs near a usage limit are kept the same way. Nothing is written on `/clear` or when a session ends. Each handoff leaves a dim line in the transcript with its path, so you can see it was written even from your phone.

**Near a usage limit.** On a subscription, when the 5-hour or weekly limit reaches **98%** (`limitHandoff`), pilot-light writes a handoff on its own, whatever the mode, so the work can continue after the limit resets. It writes at most one per limit window, at the end of the turn. Leave some room: a turn that reaches 100% stops before the handoff can be written. `/pilot set limitHandoff 0` turns this off.

### The Handoffs panel

`/handoffs` opens the panel beside the transcript. Each handoff is a card with its title, where and when it came from, and its next step, done summary or blocked reason.

![The Handoffs panel listing three handoffs](images/pilot-light-handoffs.png)

| Key | In the list |
|---|---|
| `1`–`9` | Open that row |
| `t` / `s` / `a` | **This folder** only / this folder **+ Subfolders** (the default) / **All** folders. In a repository, "this folder" is the whole repository, its worktrees included, wherever in it the session is working |
| `f` | **Find**: filters as you type on title, goal, next step, reason, folder, branch, project, status or tag |
| `x` | Clear the find |
| `w` | Write a handoff now |
| `h` | Help: every key, status icon and tag |
| `q` or Escape | Close the panel |

`/handoffs [here|sub|all] [words]` opens it on that scope and search, for example `/handoffs all oauth`.

Open a row to read the whole handoff. From there:
- **Resume** (`r`) runs `/clear`, then picks it up in the fresh conversation.
- **Copy path** (`c`) copies the file's path.
- **Delete** (`d`) removes the file at once. It does not go to the Trash.
- **◂ Prev** / **Next ▸** (`p` / `n`) step through the list, and **← Back** (`b`) returns to it.
- **Versions**: an automatic handoff shows a strip of its kept versions, newest first (`v3 · 12m`, `v2 · 42m`). Press one to read it, or step with `e` (earlier) and `l` (later). **Resume** picks up the version on screen.

The focus stays in the panel as you move: a row opens on **Resume**, **← Back** lands on the row you came from, and Enter in **Find** lands on the first match. Tab moves between rows and buttons; Enter presses the one under the focus.

Statuses: ✅ complete, 🚧 incomplete, ⛔ blocked, ❔ unknown. Tags: `cache` (written before the cache expired), `idle` (written after the conversation sat idle), `v2` (an automatic handoff's version), `+2 earlier` (that many earlier versions are kept under this row), `asked` (on request), `limit` (near a usage limit), `older` (its session wrote a newer one).

The newest handoff under this folder, from this session or another, shows as a chip on the band's second line (`↩ 2h · auth-refresh 🚧`) and opens in the panel. It moves to each new handoff as soon as it is written. A handoff another session writes, replaces or deletes shows within 30 seconds.

### From a phone, the web, or a narrow terminal

The panel draws only in the terminal and the desktop app. Elsewhere, handoffs come back as text:

- `/handoffs` sent from a phone or the web lists them as numbered text, then offers the newest three to resume. Pick one and it clears the chat and resumes it.
- `/handoffs list [here|sub|all] [words]` prints the list anywhere.
- `/handoffs resume <n>` clears and resumes row *n* of the last list. `latest`, or no number, is the newest in this folder and below.

## Settings

`/pilot settings` lists every setting and its value. `/pilot set <setting> <value>` changes one and applies it to this session, for example `/pilot set coldConfirm warn`. Other sessions pick it up when they next start.

| Setting | Values | Default | What it does |
|---|---|---|---|
| `coldConfirm` | `ask`, `warn`, `off` | `ask` | `ask` shows the Send/Cancel dialog, `warn` shows a toast and sends, `off` does nothing |
| `cacheTaxTokens` | number | `20000` | Only check cold sends whose context is at least this many tokens |
| `defaultMode` | `off`, `warm`, `handoff`, `both` | `off` | The mode each session starts in |
| `limitHandoff` | 0–100 | `98` | Write a handoff when the 5-hour or weekly limit reaches this % used; `0` turns it off |
| `idleHandoffMinutes` | 0–55 | `10` | In Handoff and Both modes, write a handoff after this many idle minutes, as the next version of the conversation's automatic handoff; `0` turns it off |

## Needs the 1-hour cache

API-key, Bedrock, Vertex and Foundry sessions, and subscriptions running on usage credits, get a **5-minute** cache. Pinging that often is not worth it, so keep-warm refuses and asks you to add this to your Claude Code settings:

```json
{ "promptCacheTtl": "1h" }
```

Claude Code can also compact a long idle session on its own. The handoff only writes a file and never touches the transcript, so the two do not conflict. Set `"idleCompaction": false` if you would rather keep only the handoff.

## Privacy

All token counts come from Claude Code itself, and any cost figure is an estimate, not your bill. Nothing leaves your machine except the keep-warm and handoff requests, which go through your own Claude session.

## Your data

Everything pilot-light keeps is in `~/.ai-shared-state/pilot-light/` (`/pilot settings` prints the path):

- `config.json`: your settings
- `state/handoffs/`: one Markdown file per handoff, grouped by month
- `state/clocks/`: each session's cache clock, one small file per session, removed two weeks after its last reply

The handoffs are plain Markdown with a header, so you can search them with any tool. A file pilot-light cannot read is never written over; it logs it once and leaves it for you to fix or remove.

Uninstalling the plugin leaves the folder in place. Delete `~/.ai-shared-state/pilot-light/` to remove your data.
