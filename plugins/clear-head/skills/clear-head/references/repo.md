# Environment repo and issues

All GitHub access goes through the `gh` CLI with `--repo <owner>/<repo>`. If a runtime can't use gh, only this file changes.

## Labels

Setup creates these with `gh label create <name> --color <hex> --description <text> --force`.

| Label | Kind | Color |
| --- | --- | --- |
| `identify` | status | `d4c5f9` |
| `next-action` | status | `0e8a16` |
| `in-progress` | status | `1d76db` |
| `waiting` | status | `fbca04` |
| `someday-maybe` | status | `c5def5` |
| `project` | type | `5319e7` |
| `priority` | type | `b60205` |
| `decision` | type | `006b75` |
| `owner:agent` | ownership, added only by the user | `000000` |

Change status by removing the old status label and adding the new one in one call, so an issue never carries two: `gh issue edit <n> --remove-label waiting --add-label next-action`.

## Issue body

GTD writes the title and every line above `Source excerpt` in its own words. Source text appears only inside the quoted excerpt.

```markdown
**Summary:** Sam asked for the Q3 deck numbers by Friday.
**Next action:** Reply to Sam with the revenue table from the Q3 deck.
**Context:** Sam is a key contact (priority 1). Fits focus area "Finance".
**Waiting on:** (waiting issues only) Dana, venue options. Follow up Dec 4.

### Source excerpt
> From: Sam Lee <sam@example.com> · 2026-11-20 · [Re: Q3 deck](https://mail.google.com/...)
> Can you send me the revenue numbers from the Q3 deck by Friday?

gtd-source: gmail-personal/thread/18c2f rev=18c3a
```

- **Source key line.** One per linked item: `gtd-source: <source>/<kind>/<id> rev=<rev>`. `<source>` is the source file's name without `.md`. The line records the rev at creation and never changes after it is written.
- **Later revs.** Every comment GTD adds for a later rev starts with `gtd-rev: <key> <rev>`. So does the comment GTD adds after sending an approved reply, with the rev the sent message gives the item. For a source whose item is one message, such as iMessage, that is a new key, and the comment links it to the issue. The handled rev of a key is the newest `gtd-rev` for it, or the key line's rev.
- **Projects.** Each action issue says `Part of #50` in its body. When GTD adds an action to a project, it also comments on the project naming the new issue. It never rewrites the project body, so the body rule below holds.
- **Linked issues.** A new issue for a new message on a closed issue says `Follows #38`.

## Create or update

1. Look up the key in this run's [key index](#key-index).
2. No issue for the key: `gh issue create --title <title> --body-file <file> --label <status>[,<type>]`. Use `--body-file` so quoting can't break the body. Add the new number to the index.
3. Issue exists, same handled rev: the item was already handled. Do nothing.
4. Issue exists, new rev: `gh issue comment <n> --body-file <file>`, starting with the `gtd-rev` line, and update the index. The index was read this run, so a comment an earlier run posted already counts as handled and is never posted twice.
5. Adding a source key to an existing issue: re-read the body with `gh issue view <n> --json body` right before editing, append only the new key line, and write it back with `gh issue edit <n> --body-file <file>`. GTD edits bodies only to add a key, so edits from people and agents are never lost.
6. Closing: `gh issue close <n> --comment <outcome>`.

## Key index

The key index maps each source key to its issue, that issue's state, and the handled rev. It is never stored. Build it once per run, right after taking the lock, from every issue, open and closed:

```
gh issue list --repo <r> --state all --limit 5000 --json number,state,body,comments \
  --jq '.[] | .number as $n | .state as $s | (.body, .comments[].body) | split("\n")[]
        | select(startswith("gtd-source: ") or startswith("gtd-rev: ")) | "\($n) \($s) \(.)"'
```

Each output line is `<issue> <state> gtd-source: <key> rev=<rev>` or `<issue> <state> gtd-rev: <key> <rev>`, oldest first within an issue. The handled rev of a key is its last `gtd-rev` line, or its `gtd-source` rev when it has none. Raise `--limit` above the repo's issue count when it nears 5000. Avoid `gh search`, which lags and is rate limited. Add each issue the run creates or comments on to the index as you go.

## Queries

| Need | Command |
| --- | --- |
| Pickup queue | `gh issue list --label next-action --state open --json number,title,labels,assignees,updatedAt` |
| Agent queue | Add `--label owner:agent` to the pickup queue |
| Recently closed | `gh issue list --state closed --search "closed:>=<date>" --json number,body,closedAt` |
| Open `identify` | `gh issue list --label identify --state open` |
| Projects | `gh issue list --label project --state open --json number,title,body` |
| A project's actions | `gh issue list --state all --json number,state,labels,body` and match `Part of #<n>` locally |
| Weekly priorities | `gh issue list --label priority --state open` |

## Repo files

Read context files from a local clone when one exists, otherwise with `gh api repos/<r>/contents/<path> --jq .content | base64 --decode`. Write repo files only in setup, doctor, or with the user's approval, by committing to a local clone and pushing. Never change `context/focus.md` or `context/roles.md` without approval.
