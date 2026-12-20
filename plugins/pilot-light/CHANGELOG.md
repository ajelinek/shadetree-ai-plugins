# Changelog

## 0.15.0 — 2026-12-20

- Asking Claude in your own words to "write a handoff" now saves a pilot-light handoff, listed in `/handoffs`. pilot-light gives Claude a `write_handoff` tool (with an optional focus) and tells it not to write a handoff file of its own; before, Claude wrote a Markdown file into the repo that `/handoffs` never saw.
- In Handoff and Both modes, a handoff is written once the conversation has sat idle for 10 minutes (`idleHandoffMinutes`; `0` turns it off), while the cache is still warm. A Mac that went to sleep before the cache expired used to leave no handoff at all.
- Fix: the Handoffs panel no longer gives the keyboard back to the prompt after a press. Opening a row, **← Back**, **Find**, **Clear**, Prev / Next, a version, Help and Delete each redraw the panel without the button that held the focus, so the next key went to the prompt. Each now puts the focus on what the new view shows: a row opens on **Resume**, Back lands on the row it came from, Find on its field, and Enter in Find on the first match.
- An open automatic handoff shows its kept versions as a strip, newest first (`v3 · 12m`, `v2 · 42m`), the open one marked; press one to read it, or step with `e` / `l`. An earlier version says that Resume picks up that version.
- An open handoff lists its keys under its buttons; Help names Tab for moving between rows and buttons.
- A conversation's automatic handoffs are versions of one: each idle or expiry handoff counts up in its frontmatter (`version: 2`), the list shows them as one row (`idle · v3 · +2 earlier`), and **◂ Earlier** / **Later ▸** (`e` / `l`) step through them in the open document. The newest five are kept.
- A handoff you ask for is its own thing: it is never a version, never removed, and the idle or expiry handoff is still written after it.
- "This folder" is the repository, not the folder the session happens to be in. Claude changing directory used to hide every handoff written from the repository root, from the chip and from `/handoffs`; a handoff written in a worktree now lists under its repository too. Handoffs carry a `root` stamp for this; older ones are placed by their folder.
- Fix: a `/clear` while a handoff was being written stamped it with the new conversation's id, whose first automatic handoff then replaced it.
- Fix: a reply that began while a handoff was being written no longer counts as covered by it, so `✎ saved` and **Fresh from handoff** don't point at a handoff that misses it.
- Fix: two rereads of the handoffs at once could leave the older list showing until the next handoff was written.
- After `/resume`, the resumed conversation's cache clock comes back, so the gauge shows and a cold first message asks before sending.
- After `/clear`, the new conversation gets its own handoff near a usage limit; before, one per window per process.
- The handoff's task count reads the Task tools (`TaskCreate`, `TaskUpdate`), which took `TodoWrite`'s place.
- Each session's cache clock is its own file in `state/clocks/` (was one shared `state/clocks.json`, where sessions overwrote each other's entries). Files are written with a rename instead of running `mv`, and temp files an interrupted write left behind are cleaned up. The old `clocks.json` is not read; delete it.
- A handoff written, replaced or deleted by another session shows in the panel and on the chip within 30 seconds, instead of up to 5 minutes. Every handoff this session writes refreshes the list at once.
- A keep-warm ping no longer counts as new conversation, so in Both mode a handoff already saved isn't written again when the window ends.
- The band's chip follows the newest handoff under this folder, this session's own included, and moves as soon as one is written. It used to keep showing the handoff found at startup, and a handoff written before cache expiry wasn't picked up until the 5-minute reread.
- **Resume** in the Handoffs panel runs `/clear` first, then resumes in the fresh conversation, as the cold-send dialog and `/handoffs resume` already did.
- Keep-warm says when it works: each ping shows a toast with the time the cache now lasts until, and the band shows `♨ warmed 10:42` until your next reply.
- A saved handoff shows on the band as `✎ saved 10:47` in every mode, a handoff written on request included.

## 0.14.0 — 2026-12-01

- Data moved to the shared, vendor-neutral root `~/.ai-shared-state/pilot-light/` (was `~/.shadetree-ai-plugins/pilot-light/`); the override variable is now `AI_SHARED_STATE_HOME`. Existing data is not carried over: move the old folder yourself to keep it.

## 0.13.0 — 2026-11-30

- The band shows as much as fits on one line and gives up detail one piece at a time as it narrows: tighter dividers, the 7d reset in whole days (`3d+`, to the minute in its last day), no `cache` label, no mode time, no reset times, no hours picker, no gauge labels. It is measured from what it would draw, so a longer value (`Keep warm`, `cache cold 23m ago`) steps down sooner.
- When even the shortest line is too wide, each piece wraps whole. The cache time, mode, hours and mode time used to squeeze into a one-character column.
- **Warm → handoff** is now **Both** on the band and in `/pilot`.
- The mode's time is the time alone, in gray (`12:00` instead of `handoff 12:00` or `until 12:00`).
- Fix: **Both** no longer switches itself to **Off** after writing its handoff. It stays on Both, shows `✎ saved`, and writes nothing more until your next reply, which also starts the keep-warm hours again. Previously the band showed only `Off`, so it looked as if no handoff had been written.
- A failed expiry handoff, or a timer that wakes after the cache has already expired (a laptop asleep), leaves the mode as it was, instead of switching it to Off.

## 0.12.1 — 2026-11-29

- Command output no longer says `pilot-light: pilot-light:`. Claude Code already names the plugin, so `/pilot`, `/handoff` and `/handoffs` drop their own prefix.
- When the band is too narrow, such as with the Handoffs panel open, whole gauges move to a second line instead of a gauge breaking in two (`ctx` / `7%`).
- The Handoffs panel asks for 72 columns instead of 64, so cards wrap less and an open handoff shows its header. Claude Code still caps it at 45% of the terminal.
- README rewritten for people installing the plugin, with screenshots.

## 0.12.0 — 2026-11-29

- **✎ H** on the band now writes a handoff instead of opening the Handoffs panel, and it is the first thing on the band, so `ctrl+x tab` lands on it. It toasts `writing a handoff…`, then where the file went, and shows `✎ H…` while it writes; a second press waits for the first. Open the panel with `/handoffs` or the band chip.
- Fix: pressing the band chip when the panel can't open now says why instead of doing nothing.
- The hooks module is split by job (`band.tsx`, `pane.tsx`, `panel.ts`, `store.ts`), clearing code-guard's complexity findings.

## 0.11.0 — 2026-11-29

- Data moves to `~/.shadetree-ai-plugins/pilot-light/`, the folder every ShadeTree plugin shares and the storage plugin serves, instead of Claude's per-plugin data folder. Every install (marketplace, dev, synced) now reads and writes the same handoffs; before, each had its own `CLAUDE_PLUGIN_DATA` folder, so the Handoffs panel showed none written by another install. Earlier data is not moved; the plugin starts fresh.
- The home is found from `HOME` (or `SHADETREE_AI_PLUGINS_HOME`, which moves the root) in Claude's own environment, read with `$.env.get`, not from the hook environment, which has no `HOME`.
- The folder now stays when you uninstall the plugin; delete it to remove your data.

## 0.10.0 — 2026-11-29

- Fix: the band, `/pilot settings` and the Handoffs panel failed with "no HOME to find the plugin home in" — the hook environment never carries HOME.
- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}`, named by the engine, instead of `~/.shadetree-ai-plugins/pilot-light/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope (`--keep-data` keeps it).
- `SHADETREE_AI_PLUGINS_HOME` is no longer read.
- Handoffs panel redesign:
  - Three scopes: **This folder** (`t`), **+ Subfolders** (`s`, where every open starts) and **All** (`a`), each with its count.
  - **Find** (`f`) filters as you type across title, goal, next step, reason, folder, branch, project, status and tag; `x` clears it. `/handoffs [here|sub|all] [words]`.
  - **Help** (`h`) lists every key, status icon and tag.
  - Close with `q` or Escape.
  - Each handoff is a card: the title wraps instead of being cut, then a coloured context line (folder, branch, age, tags) and the next step, done summary or blocked reason, with a rule between cards. The panel asks for a 64-column dock.
  - Status icons are now ✅ 🚧 ⛔ ❔, all two cells wide so titles line up (also on the band chip).
  - A document shows its goal, next step and reason as labelled lines, steps with `n` / `p`, and Delete moves on to the next one.
- Handoffs without the panel:
  - `/handoffs` sent from a phone or the web (Remote Control) lists the handoffs as numbered text in the transcript, then asks which of the newest three to resume; a tap clears the chat and resumes it in the fresh conversation.
  - `/handoffs list [here|sub|all] [words]` prints that list anywhere; `/handoffs resume <n|latest>` clears and resumes a row of it. A terminal that can't place the panel gets the list too.
- Every handoff (before cache expiry, near a usage limit, the panel's Write) leaves a system line in the transcript with its path, so a chat opened later, from a phone too, shows it was written. The model never reads it.
- A cold send with a handoff saved since the conversation's last reply (any trigger, not only Handoff mode) offers **Fresh from handoff**: `/clear`, then the handoff resumed with the held-back message after it.
- Fix: after `/clear` the band stopped refreshing and the handoff list stopped rereading (the timers were cancelled with no `session.start` to restart them). They now carry on, and the old conversation's cache clock and handoff are dropped.

## 0.9.0 — 2026-11-28

- Data moves back to one ShadeTree root, `~/.shadetree-ai-plugins/pilot-light/`, instead of Claude's per-plugin data folder (`CLAUDE_PLUGIN_DATA` is no longer read). Earlier data is not moved; the plugin starts fresh.
- The folder now stays when you uninstall the plugin; delete it to remove your data.
- The handoff chip moves to a second line of the band, shown only when another session's handoff is waiting, so the first line keeps to the gauges.
- The band no longer shows "waits for first reply" next to the mode before the first reply; the note appears once something is scheduled.

## 0.8.0 — 2026-11-28

- Data now lives in Claude's per-plugin data folder, `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/pilot-light-shadetree-ai-plugins/`), instead of `~/.shadetree-ai-plugins/pilot-light/`. Earlier data is not moved; the plugin starts fresh. Claude removes the folder when the plugin is uninstalled from its last scope.
- `SHADETREE_AI_PLUGINS_HOME` still overrides the location (tests use it).

## 0.7.0 — 2026-11-27

- A handoff is written on its own when the 5-hour or 7-day limit reaches 98% used, in any mode, so the work can go on in a fresh session after the reset. It is written when the turn ends (a fork can't run mid-reply), at most once per session per window, and not again after a restart (a `limit` handoff this session already wrote in the window counts). A toast gives the path; `claude -p` runs never write one.
- New setting `limitHandoff` (0–100, default 98; `0` turns it off): `/pilot set limitHandoff 95`.
- Handoffs carry `trigger: limit` for these, and the panel shows "near a usage limit".

## 0.6.1 — 2026-11-27

- The band's cache time and the 5h reset now count down while you sit idle, and are right the moment you reopen an older session. In the terminal and the desktop app each is drawn by a small surface module (`hooks/countdown.tsx`) that works the time out from its end time once a minute, so it no longer waits for the band to be redrawn (before, it often moved only when you sent a prompt). Mobile and VS Code still draw them as text, refreshed every 30 s.
- The band steps a minute at a time: under a minute reads `<1m` (`cache <1m`, `cold <1m ago`) instead of seconds.

## 0.6.0 — 2026-11-27

- The Handoffs panel replaces the hub. **H** on the band (or `/handoffs`, `/handoffs all`) opens it in **This folder**: handoffs written from the current folder and everything under it, newest first, two lines each (status, title, folder, age; then the next step). **All handoffs** adds other folders, older snapshots of a session, and files whose folder can't be told.
- Select a handoff to read the whole document, rendered as Markdown in the panel (its frontmatter as a yaml block). **Resume** picks it up in this session, that snapshot even when a newer one exists; **Copy path**; **Delete** removes the file at once (`rm`, no Trash, no undo). **✎ Write handoff** in the panel and `/handoff [focus]` write one now.
- The band chip shows the newest handoff another session wrote under this folder and opens it straight in the panel. The band's ✎ Handoff and Hub buttons are gone.
- Each handoff is stamped as it is written: `cwd`, `project`, `branch`, `sessionId`, `writtenAt` and `trigger` (`expiry` or `asked`) join its frontmatter, so the file says where it came from. Files without a stamp list under All handoffs only.
- Removed with the hub: `/hub`, its pane, widget, alerts and startup open; `/where`; session records (`state/sessions/`), the heartbeat, the inbox (`state/inbox/`) and `state/hidden.json`; cross-session replies, nudges, snooze, mark done and archive; keep-warm while waiting. The settings `hubAtStart`, `alerts`, `stuckFailures`, `stuckMinutes` and `warmWhileWaiting` are no longer read. Old files in those folders are left alone; delete them if you like.

## 0.5.0 — 2026-11-27

- Data now lives in `~/.shadetree-ai-plugins/pilot-light/` (`config.json`, `state/` with `sessions/`, `handoffs/`, `inbox/`, `hidden.json`, `clocks.json`), shared by every host on the machine; `SHADETREE_AI_PLUGINS_HOME` moves the root and the home is `chmod 700`. Earlier data is not moved; the plugin starts fresh.
- Settings are read from `<home>/config.json` with defaults; `userConfig` / `pluginConfigs` are no longer read.
- `/pilot settings` lists the settings and whether `config.json` is missing, ok or invalid (defaults in use); `/pilot set <setting> <value>` changes one, saved atomically and applied to the session at once. An invalid `config.json` is never written over, and a save that fails says so and leaves the setting unchanged. The settings no longer appear as `/config` rows.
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
