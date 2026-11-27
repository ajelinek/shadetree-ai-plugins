---
feature: handoffs-panel
fid: F001
status: todo
---

# Handoffs Panel (F001) — High-Level Design

## 1. Feature Overview

Replace Pilot Light's Hub with a Handoffs panel. The band shows context, cache, and usage limits and lets you write a handoff. The panel gives you one place to find, read, resume, and delete saved handoffs.

### In Scope

- Open **Handoffs** from the Pilot Light band. Start with **This folder**, which includes the current folder and its subfolders. Switch to **All handoffs** to browse across folders.
- Browse individual handoffs, newest first. Select one to read the full document in the panel.
- Resume from the selected handoff in the current session, copy its path, or move it to Trash.
- Open the latest handoff directly in the panel from the band chip.
- Write handoffs on demand or before the cache expires through the existing cache modes.

### Removed with the Hub

- The `/hub` command, Hub button and badge, startup panel, and desktop widget.
- The live session list, status groups, session details, and cross-session usage and cache summaries.
- Cross-session replies, nudges, handoff requests, and jumps to other sessions.
- Session snoozing, marking done, archiving, and bulk archiving from the Hub.
- Hub alerts and automatic keep-warm for sessions waiting on input.

### Out of Scope

- Editing handoff documents and managing Claude Code sessions from the panel.

## 2. Acceptance Criteria

- Each normal panel open starts in **This folder**. Handoffs from descendant folders appear alongside handoffs from the current folder. Sibling folders appear only in **All handoffs**.
- **All handoffs** includes older snapshots from the same session and saved handoffs whose source folder cannot be determined. Each snapshot can be opened on its own.
- Selecting a handoff displays the entire document. **Resume** uses that snapshot even if a newer handoff exists from the same session.
- Moving a handoff to Trash removes that snapshot from both scopes. Other snapshots from the same session remain available.
- A newly written handoff, whether manual or cache-triggered, appears under its source folder the next time the panel is opened.

## 3. User Journey

- **I write a handoff before stepping away.**
  - I can write it now from the band or set Pilot Light to save it before the cache expires.

- **I open Handoffs when I come back.**
  - **This folder** shows the handoffs from my current folder and its subfolders, newest first.
  - If I was working elsewhere, I switch to **All handoffs**.

- **I select a handoff and read it.**
  - The panel shows the full document so I can read the decisions, open items, and next steps.
  - I can return to the list and open a different snapshot.

- **I decide what to do with the selected handoff.**
  - **Resume** picks up the work in this session. **Copy path** gives me a reference I can use elsewhere.
  - I can move an obsolete handoff to Trash and keep browsing the list.
