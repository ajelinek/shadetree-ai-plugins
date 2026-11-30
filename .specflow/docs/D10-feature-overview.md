# D10 — Feature Overview

**Product**: ShadeTree AI plugins
**Last updated**: 2026-11-29

---

## Summary

The features designed so far across the plugin marketplace, one capability per plugin. Each feature's documents live in `.specflow/features/<fid>-<slug>/`. Features designed before SpecFlow was set up keep their original design document as `design.md` and have no `overview.md` yet.

---

## 🟢 C001 — Pilot Light: session gauges and handoffs

_A band above the Claude Code prompt that shows how much room is left, keeps the prompt cache from going cold, and carries work between sessions through handoffs._

### 🟢 F001 — Handoffs Panel

One place to find, read, resume and delete saved handoffs, replacing the hub.

- The panel lists handoffs for this folder, this folder and below, or every folder
- Find filters the list by any word as you type
- Opening a handoff shows the whole document, with Resume, Copy path and Delete
- From a phone or the web, handoffs come back as a numbered text list with a tap to resume
- The band chip shows the newest handoff another session wrote under this folder

**Dependencies**: F002

---

### 🟢 F002 — Band and Cache Modes

The band's gauges and the modes that act before the prompt cache expires.

- The band shows context, 5-hour and weekly usage with their resets, and the cache clock
- Keep warm renews the cache for a chosen number of hours, then stops
- Handoff mode writes a handoff before the cache expires
- Sending on a cold cache asks first when the context is large
- Nothing spends tokens unless the person picks a mode

**Dependencies**: None

---

### 🟢 F003 — Session Tracker and Handoffs (retired)

Session records, `/where`, and automatic handoffs. Retired in 0.6.0; handoffs now stamp their own folder and session, and F001 lists them.

- Recorded where every session left off
- Wrote handoffs automatically or on demand
- Answered "where did I leave off?" in the chat

**Dependencies**: F002

---

### 🟢 F004 — The Hub (retired)

A pane of every Claude Code session on the Mac, sorted by what needs the person. Retired in 0.6.0 and replaced by F001.

- Showed which sessions were waiting, stuck, working or finished
- Let the person answer, nudge, jump to, snooze or archive a session

**Dependencies**: F003

---

## 🟢 C002 — Code Guard: checks on code Claude writes

_Reports complexity and duplicate code in what Claude writes, so it is fixed in the same turn._

### 🟢 F005 — Complexity and Duplication Checks

Hooks that measure each edit and the turn's changes against configurable limits.

- Each edit is checked for complexity, function length, parameters and file length
- Each turn's changed files are checked for code copied from the rest of the project
- Only what the current work made worse is reported
- A level preset decides whether findings are logged, shown to Claude, or must be fixed
- The person sees an end-of-turn summary of what was flagged, fixed and silenced

**Dependencies**: None

---

## 🟢 C003 — Clear Head: Getting Things Done

_Runs the Getting Things Done method across the person's sources and keeps the task list as GitHub issues in a private repo._

### 🟢 F006 — GTD Across Sources

One skill that captures from every configured source and keeps the queue in GitHub.

- Each environment has its own private repo holding its settings, context and issues
- Capture reads sources without changing them and turns items into issues
- Every change to a source is a proposal the person approves
- Weekly review and engage modes work from the same queue

**Dependencies**: None

---

## 🟢 C004 — Claude Usage Analyzer (removed)

_Analyzed how the person uses Claude and ranked fixes. The plugin has been removed from the marketplace._

### 🟢 F007 — Setup and Effectiveness Checkup

A dashboard that opened with a ranked list of fixes for how Claude was set up and used.

- Suggested which chats belong in which Projects
- Flagged stale work, model and effort fit, and when plan limits were hit
- Flagged stale memory, standing folder access, and unused connectors, skills and plugins
- Read-only: never moved, renamed or deleted anything

**Dependencies**: None
