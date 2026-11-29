# pilot-light 0.4.0 — the hub

> **Superseded in 0.6.0:** the hub, `/where`, session records and the inbox were removed; handoffs now stamp their own folder and session, and the Handoffs panel lists them. See [F001](../plugins/pilot-light/F001-handoffs-panel.md).

> **Storage since 0.9.0:** everything is in `~/.shadetree-ai-plugins/pilot-light/` (`$SHADETREE_AI_PLUGINS_HOME/pilot-light` when set; paths below written as `${CLAUDE_PLUGIN_DATA}` mean this folder) — records, handoffs, inbox and hub state in `state/`, settings in `config.json` via `/pilot set` (no `userConfig` or `$.store`). See the [README](../plugins/pilot-light/README.md#your-data).

A pane that shows every Claude Code session on this Mac, sorted by what
needs you: who is waiting on you and why, who is stuck, who is working, and
who is finished. It lets you answer, nudge, jump, snooze or archive without
switching sessions.

Mockup: [Pilot Light Hub](https://claude.ai/artifact/TLJz6GfMCSk5fpGsXa8GUM)
(desktop pane, session detail, widget, terminal pane).

Builds on the 0.3.0 session tracker ([pilot-light-0.3.0-design.md](pilot-light-0.3.0-design.md)):
the per-session record files are the hub's data source.

## 1. Scope: only what the sidebar can't do

Claude Desktop's sidebar already groups sessions by state, puts a dot on
one that needs input or failed, shows a status line, and opens sessions in
split view or a window. The hub does not repeat that. It adds:

| Gap | Hub answer |
|---|---|
| Why a session needs you | The exact command, question or "your turn" on the row |
| Stuck work looks like "running" | Stuck detection (§5) |
| Answering means switching | Answer, reply or nudge from the row (§7) |
| No cost signal | Cache countdown per waiting row; top spenders in the header |
| A usage limit stops everything at once | A **Paused** state with the reset time |
| Crashed vs. idle look the same | An **Ended** state from a heartbeat |
| Long waits get buried | Needs you sorted by wait time |
| Noise | Snooze a session |
| You're in another app | Alerts on state changes (§8) |
| Loops run many subagents | Agent counts; the failing agent named |
| CLI sessions aren't in the sidebar | CLI rows beside desktop rows |

Left to the sidebar: folders, starting sessions, pins, groups, rename,
split view.

**Covers:** Claude Code sessions in the desktop Code tab and the CLI, on
this Mac, with pilot-light installed. Desktop sessions without it show as
plain rows (§10). **Not covered:** Cowork sessions (they run in the app's
VM, store their state in an internal format, and pilot-light is a Claude
Code mod), cloud sessions, and other machines.

## 2. Decisions

| Topic | Decision |
|---|---|
| Home | pilot-light, version 0.4.0. No new plugin. |
| Data | Each session writes only its own record (0.3.0 layout), now `schemaVersion: 2`. The hub reads all of them. No index, no server. |
| Freshness | Records are written on events and on a 15 s heartbeat; the pane reads on a 5 s `$.clock` tick (no file watch exists). |
| Where it shows | A pane (`$.ui.open`, id `hub`): docked on desktop and in a wide fullscreen terminal, inline otherwise; `placement: 'widget'` on desktop for the glance. Opened by `/hub`, a band button, or at start (option). |
| One tree | The same `ui.render` tree for desktop and terminal, sized to `e.props.bodyColumns`; `placement === 'widget'` draws the glance. |
| Answers | Written to the target's inbox; the target's own pilot-light applies them (§7). The hub never drives another process. |
| Status | Derived by rules from the record (§5), never by a model call. |
| Sidebar | Read-only use of the desktop's session list (`$.mcp.call` on `ccd_session_mgmt`), plus archive. The hub doesn't change sidebar groups or pins. |

## 3. Data

### Record additions (`schemaVersion: 2`)

All new fields are optional, so a v1 record still reads (it shows as Idle
or Ready to archive from its `status`).

```jsonc
{
  "schemaVersion": 2,
  "surface": "desktop",              // desktop | cli, from $.session.surface()
  "pid": 3549,                       // for Ended detection
  "beatAt": "2026-11-27T01:20:15Z",  // heartbeat, every 15 s while the process runs
  "live": {
    "state": "working",              // working | idle | waiting | ended
    "since": "2026-11-27T01:19:02Z",
    "tool": "Edit hooks/tracker.ts", // current tool and short target, while working
    "agents": { "running": 3, "failing": "lint-worker" }
  },
  "waitingOn": {                     // present only while state is waiting
    "kind": "permission",            // permission | question
    "toolUseId": "toolu_…",
    "text": "Bash  npm run db:migrate -- --env staging",
    "options": ["Show the estimate", "Wait for real usage"],  // question only
    "since": "2026-11-27T01:14:40Z"
  },
  "errorStreak": { "tool": "Bash", "key": "npm test auth/refresh", "count": 4, "last": "401 on token rotate" },
  "limit": { "kind": "5h", "resetsAt": "2026-11-27T03:40:00Z" },  // a rate-limit stop
  "cache": { "at": "2026-11-27T01:14:40Z", "ttlMs": 3600000 },    // copied from the band's clock
  "spend": { "tokensIn": 812000, "tokensOut": 41000 },            // this session's total
  "endedAt": "2026-11-27T02:00:00Z",
  "snoozedUntil": "2026-11-27T02:20:00Z",
  "dismissed": false                 // 0.3.0 field; true = "I'm done with this"
}
```

### Inbox

`${CLAUDE_PLUGIN_DATA}/inbox/<session-id>/<ms>-<rand>.json`, one file per
answer, written by the hub, read and deleted by the target:

```json
{ "kind": "answer", "toolUseId": "toolu_…", "value": "Show the estimate", "from": "<hub session id>", "at": "…" }
```

`kind` is `answer` (question), `verdict` (`allow` / `deny` for a
permission), `prompt` (your turn) or `nudge` (a stuck session). An answer
whose `toolUseId` no longer matches the target's `waitingOn` is dropped
and logged, so a late click never answers the next question.

## 4. Hooks that write it

| Event | Writes |
|---|---|
| `session.start` | `surface`, `pid`, `live.state = idle`; starts the heartbeat |
| `turn.start` | `live.state = working`, `since` |
| `tool.call` (before `next`) | `live.tool`; for `AskUserQuestion`, `waitingOn` (question + options) and `state = waiting` |
| `tool.call` (after `next`) | clears `live.tool`; updates `errorStreak` (same tool + same command key and an error result raises it; any success resets it); clears a question's `waitingOn` |
| `classic.PermissionRequest` | `waitingOn` (permission + command), `state = waiting`; cleared when the call runs or is denied |
| `turn.complete` (main thread) | `state = idle`, clears `live.tool`; 0.3.0 record update |
| `turn.complete` (`e.agentId`) / agent spawn | `live.agents` from `$.agent.list()` |
| `classic.StopFailure` with `rate_limit` | `limit` with the band's reset time |
| `session.measure` / `turn.step` | `spend`, `cache` (the band already computes both) |
| `session.end` | `state = ended`, `endedAt`; stops the heartbeat |
| `$.clock` every 15 s | `beatAt` |

Writes stay whole-file `$.fs.write` of the session's own record. The
heartbeat writes only when something changed or 15 s passed.

## 5. Status rules

Evaluated top to bottom; the first match wins. Thresholds are `userConfig`
options (§13).

| # | Group | When |
|---|---|---|
| 1 | **Ended** | `state` is `ended`, or `beatAt` is older than 60 s (the process died). Shown only until archived or 24 h. |
| 2 | **Paused** | `limit.resetsAt` is in the future. One shared line across all paused sessions: "Paused: 5-hour limit, resets 7:40p". |
| 3 | **Needs you** | `state` is `waiting`, OR `state` is `idle` and the last record `status` is not `complete` (your turn). |
| 4 | **Stuck** | `errorStreak.count` ≥ 3, OR `status` is `blocked`, OR `working` for ≥ 10 min with no tool finishing, OR a subagent is failing. |
| 5 | **Working** | `state` is `working`. |
| 6 | **Ready to archive** | `status` is `complete` with all tasks done, OR its PR merged (CLI), OR `dismissed`. |
| 7 | **Idle** | Anything else (folded into Needs you as "your turn" in practice). |

A snoozed session keeps its group but drops to a dim **Snoozed** line at
the bottom until `snoozedUntil`, and never alerts.

## 6. The pane

Layout as in the mockup's desktop and terminal artboards.

- **Header (2 lines):** `Hub · 3 need you · 2 stuck · 3 ready` and the
  read time (turns `stale 2m` past 30 s). Then 5h and 7d meters with
  reset times, and the **top spender** ("most: Auth refresh 34%" of this
  window's tokens, from `spend`). At ≥ 80% a red "near limit".
- **Groups** in §5 order, each with a glyph (`! ✗ ● ✓ ⏸ ⨯`) so state
  doesn't rely on color. Ready to archive has **Archive all**.
- **Sort:** Needs you by wait time, longest first. The others by recency.
- **Row, line 1:** key digit (1–9), title, project tag, `CLI` tag, age.
  **Line 2:** a bold lead in the group color plus one line of detail:
  `Permission: <command>`, `Question: <text>`, `Your turn: <last step>`,
  `Same failure 4x: <command>`, `Blocked: <reason>`, `Now: <tool>`,
  `Complete: <outcome>`, `Ended: <when>`.
- **Cache countdown** on Needs you rows: `cache 4m` (amber under 5 min),
  `cache cold` once expired. Answering a row with a warm cache costs about
  a tenth of a cold one; the hub says so in the expanded row.
- **Keep warm while waiting** (option, default off): when a session enters
  Needs you with a warm cache and context ≥ `cacheTaxTokens`, the target
  runs its 0.2 keep-warm until you answer or the window runs out.
- **Agents:** Working rows show `3 agents`; Stuck rows name the failing
  agent.
- **Expanded row** (one at a time): branch, tasks, ctx, cache, spend; then
  the answer controls (§7) and the actions: **Jump**, **Details**,
  **Handoff**, **Snooze**, **Mark done**, **Archive** (whichever apply).
- **Details** opens the session-detail view: why it's stuck, goal, last
  and next step, tasks, open questions, recent tool calls, files, last
  handoff.
- **Keys:** `1–9` open a row; inside it `a/b/c` pick an option, `y` allow,
  `n` deny, `j` jump, `i` details, `s` snooze, `m` mark done, `x` archive;
  `0` shows or hides Ready to archive. A footer line lists them.
- **Empty state:** "Nothing needs you. 4 working." with the Working list.

**Widget** (desktop, minimized): one line of counts in group colors (zero
in gray), the top three Needs you / Stuck rows with lead word and wait,
and `5h 62% · 7d 38%`. The whole widget is one Button that expands the
pane.

## 7. Answering in place

| Waiting on | Controls | Target applies it by | Confidence |
|---|---|---|---|
| Your turn | Reply box + Send | `$.prompt.submit({ text })`, a real turn | API exists |
| Stuck | Nudge box + Send | `$.session.send({ to: { sessionId }, text })`; arrives mid-turn as a message | API exists |
| Question | Option buttons + Other box | Its `AskUserQuestion` `tool.call` hook races `next(e)` (the local dialog) against the inbox and answers the tool with whichever comes first | **Spike S1** |
| Permission | Allow once / Deny | Its `tool.judge` hook waits on the inbox alongside the local prompt | **Spike S2** |

Rules:
- Every answer carries the `toolUseId` it was shown for; a mismatch is
  dropped (§3).
- Allow is **once**, never "always". The expanded row shows the full
  command before Allow is enabled.
- A sent answer shows "Sent. Waiting for the session to pick it up" until
  the target clears `waitingOn`, then the row moves groups.
- If S1 or S2 fails, that row shows **Jump** as its main action instead,
  and the rest of the hub ships unchanged.

## 8. Alerts

On a transition into **Needs you**, **Stuck**, **Paused** or **Ended**,
the session that owns the change calls `$.ui.notify` (OS notification on
desktop, terminal bell/OSC on the CLI) with the title and lead line, plus
`$.ui.toast` in any open hub. One alert per transition; none while
snoozed. Option `alerts`: `all` | `stuck-only` (default, since the desktop
already alerts on needs-input) | `off`.

## 9. Snooze

Expanded-row **Snooze** with 15m / 1h / until it changes. Writes
`snoozedUntil` (or a `snoozeUntilChange` flag cleared on the next state
change) into the target's record through the inbox, since only the owner
writes its record.

## 10. Sessions without pilot-light

On desktop the hub also calls `list_sessions` (desktop session list) and
shows any live session with no record as a plain row: title, project,
`running` or `idle`, a `no status` tag, and Jump. CLI sessions without
pilot-light can't be seen.

## 11. Jump, archive, done

- **Jump (desktop):** `$.process.run(['open', <session link>])` with the
  `claude://…/<id>` link from `list_sessions`. **Spike S3.** Fallback:
  copy the link and tell you to click the sidebar row.
- **Jump (CLI):** copy `cd <cwd> && claude --resume <id>` to the
  clipboard (`$.ui.copy`).
- **Archive (desktop):** `archive_session` through `$.mcp.call`; the app
  may ask you to approve each one. Undo for 10 s via `unarchive_session`.
- **Close (CLI):** inbox `close`, the target ends itself after marking its
  record done.
- **Mark done:** sets `dismissed: true` (0.3.0); the row moves to Ready to
  archive.

## 12. Commands

| Command | Does |
|---|---|
| `/hub` | Opens the hub pane (docked or inline). |
| `/hub widget` | Opens it as a desktop widget. |
| `/hub snooze <minutes>` | Snoozes this session. |
| `/where`, `/handoff`, `/pilot` | Unchanged. |

A band button **Hub (3)** shows the Needs you + Stuck count and opens the
pane.

## 13. Options (`userConfig` additions)

| Key | Default | Meaning |
|---|---|---|
| `hubAtStart` | `false` | Open the hub at session start (only where it docks). |
| `alerts` | `stuck-only` | `all`, `stuck-only`, `off`. |
| `stuckFailures` | `3` | Same failure count that means Stuck. |
| `stuckMinutes` | `10` | Working with no tool finishing for this long means Stuck. |
| `warmWhileWaiting` | `false` | Keep the cache warm while a session waits on you. |

## 14. Build plan

1. **Spikes, each a throwaway mod, before any hub work:**
   - **S1:** an `AskUserQuestion` `tool.call` hook answers from a file
     while `next(e)` has the dialog up. Does the dialog close, and does
     the model get the answer?
   - **S2:** a `tool.judge` hook returns `allow` for a non-`$.agent.call`
     call after waiting on a file. Is the allow honored, or held back?
   - **S3:** `$.process.run(['open', 'claude://…/<id>'])` focuses that
     session in the desktop app.
   - **S4:** `$.mcp.call('ccd_session_mgmt', 'list_sessions')` works from
     a mod (it shows in the mod's MCP types, untested).
2. Record v2 and the hooks in §4, with tests on the mocked clock and event
   inputs. Heartbeat and Ended.
3. Status rules (§5) as pure functions in `hub.ts`, fully unit-tested.
4. The pane: header, groups, rows, expand, keys, empty state; then the
   widget; check desktop and terminal at 40, 52 and 80 columns.
5. Answering: reply and nudge first (no spike needed), then question and
   permission per S1/S2 results.
6. Alerts, snooze, keep-warm-while-waiting.
7. Desktop-only extras: `list_sessions` rows, Jump, Archive + Undo.
8. `claude plugin validate`, `tsc`, `claude plugin test`; README section,
   CHANGELOG, version 0.4.0.

## 15. Files

```
plugins/pilot-light/
  hooks/register.tsx   + hub pane, widget, /hub, band button, inbox poll, heartbeat
  hooks/tracker.ts     + record v2 fields, merge helpers, v1 read-through
  hooks/hub.ts         new: status rules, sort, row model, alert transitions (pure)
  hooks/inbox.ts       new: inbox paths, write/read/claim, toolUseId matching (pure)
  hooks/format.ts      + glyphs, wait/cache countdown text
  types/index.d.ts     + record v2, hub state (open row, snooze, last read)
  tests/hub.test.ts, tests/inbox.test.ts, tests/hub-pane.test.tsx
```

## 16. Out of scope

Cowork and cloud sessions, other machines, phone (Remote Control shows the
sidebar, not mod panes), editing sidebar groups or pins, "always allow"
from the hub, and model-judged status.

## 17. Open questions

- If S2 fails, should Permission rows still show the command with only
  **Jump**, or move to a "needs you, open it" lead with no controls?
- Should Paused sessions resume on their own after the reset (a queued
  `$.prompt.submit("continue")`), or wait for you?
- Ended rows: keep 24 h, or until archived?
