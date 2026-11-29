# pilot-light 0.3.0 — session tracker and handoffs

> **Superseded in 0.6.0:** the hub, `/where`, session records and the inbox were removed; handoffs now stamp their own folder and session, and the Handoffs panel lists them. See [F001](../plugins/pilot-light/F001-handoffs-panel.md).

> **Storage since 0.9.0:** everything is in `~/.shadetree-ai-plugins/pilot-light/` (`$SHADETREE_AI_PLUGINS_HOME/pilot-light` when set; paths below written as `${CLAUDE_PLUGIN_DATA}` mean this folder) — records, handoffs, inbox and hub state in `state/`, settings in `config.json` via `/pilot set` (no `userConfig` or `$.store`). See the [README](../plugins/pilot-light/README.md#your-data).

pilot-light becomes the one home for **session continuity**. It records where
every session left off, writes handoffs (automatically or on demand), shows
the last one in the band, and answers "where did I leave off?" in the chat.
The standalone `handoff` plugin is retired.

Decided in a grilling session on 2026-11-26. Prior art reviewed: claude-mem,
cc-sessions, handoff plugins (apurvbazari, rhuss/cc-handoff, Remembrall),
Lattice, Attention Router, and VS Code's Where Was I / KeepGoing. None of them
puts a live view next to the chat, which this mod can do.

## 1. Decisions

| Topic | Decision |
|---|---|
| Home | Everything lives in pilot-light. Retire `plugins/handoff`. |
| Storage | pilot-light's own `CLAUDE_PLUGIN_DATA` folder (from `$.process.hookEnv()`). Never `$TMPDIR`. |
| Unit | One JSON file per session, in folders by month. No index and no SQLite. DuckDB can read the files later. |
| Metadata | Always written by hooks, with no model calls. |
| Handoff triggers | Cache-expiry mode (existing), a band button, and `/handoff [focus]`. **Not** on `/clear` and **not** at session end. |
| Handoff writer | Always `$.model.fork` with one shared prompt (cheap cache read, no transcript turn). |
| Status | Model judgment informed by the task counts. Only when a handoff is written. Sessions with metadata only show tasks or `unknown`. |
| Complete work | The handoff becomes a **completion summary** (what was done, outcome) with no next step. |
| Session start | No context injection. The band shows a chip that opens a detail card. |
| Resume | Submits "Resume from handoff <path>" into the current session and links `resumedFrom`. |
| `/where` | Scope is the cwd subtree by default, or `all`, or `<project>`. Open work comes first. The card draws in the chat. |
| Backfill | None. |
| Artifact board | Later, as a separate pilot-light skill that reads the data folder. |

## 2. Data folder

```
${CLAUDE_PLUGIN_DATA}/
  sessions/2026-11/<session-id>.json
  handoffs/2026-11/handoff-20261126-143012-<slug>.md
```

Each session writes only its own file, so parallel sessions never conflict.
The month comes from the session's **start** time and never moves. Readers
scan newest months first and stop once they have enough. The band reads
only this month and last month.

### Session record (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "id": "<session-id>",
  "cwd": "/Users/me/code/skills",
  "projectRoot": "/Users/me/code/skills",
  "project": "skills",
  "branch": "main",
  "title": "first prompt, cut to 80 chars",
  "startedAt": "2026-11-26T14:02:11Z",
  "lastActiveAt": "2026-11-26T15:40:03Z",
  "turns": 14,
  "filesTouched": ["auth/login.ts"],
  "tasks": { "done": 3, "total": 5 },
  "status": "incomplete",
  "statusReason": "refresh endpoint not done",
  "handoffPath": "…/handoffs/2026-11/handoff-…-auth-flow.md",
  "handoffAt": "2026-11-26T15:55:00Z",
  "resumedFrom": "<earlier session-id>",
  "dismissed": false
}
```

- `status` is one of `complete`, `incomplete`, `blocked`, or `unknown`. A
  record with no handoff stays `unknown`. **Mark done** sets `complete`
  by hand.
- `filesTouched` holds up to 50 paths, taken from Edit / Write / NotebookEdit
  `tool.call` results.
- `tasks` is the latest TodoWrite list's done/total, absent when unused.
- Writes happen at `session.start`, at each main-thread `turn.complete`, and
  when a handoff is written. Each write is a whole-file `$.fs.write`.
- After `/clear`, the process gets a new session id and no `session.start`
  fires. The first `turn.complete` under a new id starts a new record.

## 3. Handoff document

The fork replies with YAML frontmatter followed by the prose body:

```markdown
---
slug: auth-flow-refactor
status: incomplete            # complete | incomplete | blocked
reason: refresh endpoint and logout not done
tasks: { done: 3, total: 5 }  # copied from the record, not judged
goal: Move session tokens to httpOnly cookies
lastStep: Login route sets the cookie; tests green
nextStep: Update the refresh endpoint and logout   # omitted when complete
open: [CSRF strategy not decided, not verified on Safari]
files: [auth/login.ts, auth/session.ts]
suggestedSkills: [testing]
---
# Auth flow refactor
…the current five sections (purpose, in flight and why, decisions,
next step, suggested skills)…
```

- When the work is **complete**, the body is a completion summary (what was
  done, the outcome, where it landed: commits, PRs, paths) and `nextStep` is
  dropped.
- These rules carry over from the handoff skill: reference, don't copy;
  redact secrets and personal data; write "not verified" for anything
  unconfirmed; keep the why.
- The task counts go into the prompt, so the judgment can weigh them. The
  model decides the status.
- The mod parses the frontmatter into the session record (`status`,
  `statusReason`, `handoffPath`). A parse failure keeps the file and sets
  `status: unknown`.

## 4. Band chip and card

```
ctx ▰▰▱▱ 42%  5h ▰▰▰▱ 63% ↻2h  cache ▰▰▰▱ 41m  [↩ 2h · auth-flow-refactor ◐ 3/5]  [✎ Handoff]  [ Off ▾ ]
```

- **Chip:** the newest record in this project (same `projectRoot`, not this
  session, not dismissed) that has a handoff. The symbol shows status: `◐`
  incomplete, `⛔` blocked, `✓` complete, `?` unknown. Hidden when there's
  none.
- **Pressing the chip** opens a pane (`$.ui.open`, `rows` inline on the
  terminal, docked on desktop) with goal, last step, next step, open items,
  changed files, and age. Its buttons are **Resume**, **Open handoff**,
  **Mark done**, **Dismiss**, and **All sessions** (which runs `/where`).
- **`✎ Handoff` button:** `hotkey: "h"` (after `ctrl+x tab`), or a click on
  desktop. It writes a handoff now without ending the session and shows a
  toast with the path. A mod can't define its own prompt chord, only borrow
  an engine action's, so none is added.

## 5. Commands

| Command | Does |
|---|---|
| `/handoff [focus]` | Writes a handoff now. The focus goes into the fork prompt. |
| `/where` | Sessions whose `cwd` is this folder or under it, last 30 days. |
| `/where all` | Every project, grouped by project. |
| `/where <project>` | The project whose name matches. |
| `--all-time`, `--done` | Widen the window, or include completed work in the main list. |
| `/pilot …` | Unchanged. |

`/where` returns a `CommandOutput` card in the chat. Incomplete and blocked
sessions come first (newest first), then up to five recent others under
**Recent**. Each row shows a status badge, the title or slug, the project,
the age, and the next step. Rows with a handoff get **Resume**. The `text`
fallback (what the model reads) is the same list as plain lines.

## 6. Retiring `handoff`

- Delete `plugins/handoff` and its marketplace entry. Add a final CHANGELOG
  line in its README pointing to pilot-light.
- Its `list` operation becomes `/where`, `resume` becomes Resume, and
  `create` becomes `/handoff`.
- Remove the `~/.claude/skills/handoff` symlink once pilot-light 0.3.0 is
  installed.

## 7. Files

```
plugins/pilot-light/
  hooks/register.tsx   wiring (+ tracker hooks, /handoff, /where, chip, card pane)
  hooks/tracker.ts     record shape, month paths, merge/update, /where filter + sort
  hooks/prompts.ts     shared HANDOFF_PROMPT (frontmatter + completion rule), parser
  hooks/format.ts      + status symbols, age
  hooks/logic.ts       unchanged, minus handoffPathFor's temp dir
  types/index.d.ts     + tracker state (current record, chip, data dir)
  tests/tracker.test.ts, tests/band.test.tsx (chip, card, commands)
```

## 8. Out of scope

Backfill, idle judgment, context injection at start, SQLite or an index,
and the Artifact board (a later pilot-light skill).
