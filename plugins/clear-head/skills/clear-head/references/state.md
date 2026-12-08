# Local state

GitHub holds almost everything: the issues, their source keys, and the revs GTD handled. What it can't hold is a few small JSON documents in clear-head's ShadeTree home. Reach them only through the storage plugin's `storage_*` tools with `plugin: "clear-head"`. Never use Read, Write, Edit, or Bash on that folder. If the `storage_*` tools aren't available, stop and tell the user to install the storage plugin.

`<env>` is the environment repo written as `<owner>-<repo>`, such as `reader-home-gtd`.

| Path | Holds | Write it with |
| --- | --- | --- |
| `state/<env>/env.json` | `{"repo": "<owner>/<repo>"}`, so environments can be listed | `storage_put` with `if_rev: "absent"` before a run's first other state write. A conflict means it already exists, which is fine |
| `state/<env>/lock.json` | The run lease | [Run lock](#run-lock) |
| `state/<env>/checkpoints.json` | `{"<source>/<scope>": {"timestamp": "<ISO>", "cursor": "<cursor or null>"}}` | `storage_patch` with only the key that changes |
| `state/<env>/seen/<source>.json` | Items handled with no issue: `{"<id>": {"rev": "<rev>", "disposition": "<disposition>", "at": "<ISO>"}}` | `storage_patch` with only the item's id. [Prune](#seen-items) with `storage_put` and `if_rev` |
| `state/<env>/pending.json` | Open proposals | [Pending proposals](#pending-proposals), always with `if_rev` |

Get the current time with `date -u +%Y-%m-%dT%H:%M:%SZ`, and the host with `hostname -s`. Neither needs folder access.

**Listing environments.** `storage_list` with `prefix: "state/"`, then `storage_get` each `state/<env>/env.json`. Its `repo` is the full `owner/repo`.

**Losing state** costs little. Issues and their keys come back from GitHub, as [repo](repo.md#key-index) describes. Checkpoint scopes rescan from their initial window. Items that had no issue are judged again and dropped again quietly. Archive proposals are rebuilt by the eligibility check. Other proposals are lost, but their issues stay open, so the work isn't.

## Handled items

An item is already handled, and capture skips it, when either holds:

- The [key index](repo.md#key-index) maps its key to an issue whose handled rev equals the item's rev.
- `seen/<source>.json` has its id with the same rev.

Read each source's seen file once per run with `storage_get`. A missing file has no entries.

## Seen items

Record an item that gets no issue (`reference`, `nothing`, `no-transcript`, or `ask` while its [track proposal](actions.md#track-proposals) is open) with `storage_patch` on `seen/<source>.json`, setting only `{"<id>": {"rev", "disposition", "at"}}`. `at` is the current time.

Prune each source that read successfully once per run, after its checkpoints are set. Drop an entry when both hold:

- No queue scope of the source listed the id this run.
- It is not `ask` with an open `track` proposal.
- Its `at` is earlier than the earliest point the next run will scan in any of the source's checkpoint scopes: the new checkpoint minus the overlap, or minus `transcript_lookback` for meetings. A source with no checkpoint scope skips this test.

Write the pruned map back with `storage_put` and the `if_rev` from your read. On a conflict, prune the returned data and retry.

## Run lock

`lock.json` is `{"token": "<token>", "host": "<host>", "expires_at": "<ISO>"}`. The lease lasts 30 minutes. The token is any fresh random string, such as the run start time plus a few random characters. The `rev` a write returns is your proof that you hold the lease. Keep the newest one.

- **Take.** `storage_get` the lock.
  - Missing: `storage_put` your lease with `if_rev: "absent"`.
  - Present with `expires_at` in the past: the holder crashed. `storage_put` your lease with `if_rev` set to that lock's rev. This needs no break.
  - Present and live: it is held. Report the host and expiry, and stop.
  - A conflict on either put means another run got there first. Treat it as held.
- **Renew.** `storage_put` your token with a new `expires_at` and `if_rev` set to your held rev. Renew per item during Clarify and Organize, before each state write, and before and after any long adapter or gh call. A conflict means the lease was lost: stop at once and write nothing more.
- **Release.** `storage_delete` with `if_rev` set to your held rev, on every exit path, including errors. Forget the rev afterwards.
- **Status.** `storage_get` the lock and report the host and expiry, marked stale when it has passed.
- **Break.** Interactive runs only, after showing the status and the user confirms the holder is gone: `storage_delete` with no `if_rev`.

Only a run holding the lease writes issues, checkpoints, or seen entries. Saving the user's choices at Confirm is the one write that needs no lease, because `pending.json` catches conflicts on its own.

## Pending proposals

```json
{
  "next": 8,
  "proposals": {
    "7": {"source": "gmail-personal", "id": "t-plumber", "rev": "m-plumber-1", "proposal": "archive",
          "status": "pending", "result": null, "updated_at": "2026-11-24T16:00:00Z"}
  }
}
```

The key is the proposal id (pid). `status` is one of `pending`, `approved`, `in-flight`, `skipped`, or `kept`. The first four are **open**, and the pending count is the number of open proposals. A missing file means no proposals and `next` 1.

A proposal that is done or superseded is removed, not kept. Its outcome is already in GitHub or the source: a `gtd-rev` comment, a status change, a close with its outcome, an archived thread.

**Every change is read, change, write.** `storage_get` the file, change the data, then `storage_put` it with `if_rev` set to the rev you read, or `"absent"` when the read found no file. On a conflict, apply the same change to the returned data and retry with the returned rev. Never write it without `if_rev`. Several changes can go in one write. Set `updated_at` to the current time on every proposal you change.

| Change | What to do to the data |
| --- | --- |
| **Add** `source, id, rev, proposal` | Remove every proposal for the same source and id with a different rev, unless it is `in-flight`. Then, if one for the same source, id, and rev is `kept`, add nothing. If one with the same source, id, rev, and exact proposal string exists, add nothing; it is the same proposal. Otherwise add it as `pending` under pid `next`, and increase `next` |
| **Choice** (no lease) | Set `approved`, `skipped`, or `kept` on a proposal that is `pending`, `approved`, or `skipped` |
| **Edit** (no lease) | Remove the old proposal and add the user's version as `approved` under pid `next` |
| **In flight** | Set `in-flight` just before the write |
| **Back** | Set an `in-flight` proposal back to `pending` or `approved`, as [recovery](actions.md#recovery) says |
| **Done** | Remove it, once the adapter confirms the write |
| **Supersede** | Remove it: a newer rev, an item that left the queue, or an end state that already holds |
