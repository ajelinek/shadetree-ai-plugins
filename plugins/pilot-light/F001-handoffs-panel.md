---
feature: handoffs-panel
fid: F001
status: done
---

# Handoffs Panel (F001) — High-Level Design

## 1. Feature Overview

Replace Pilot Light's Hub with a Handoffs panel. The band shows context, cache, and usage limits and lets you write a handoff. The panel gives you one place to find, read, resume, and delete saved handoffs.

### In Scope

- Open **Handoffs** from the Pilot Light band. Start with **+ Subfolders**, which includes the current folder and its subfolders. Narrow to **This folder** (the current folder only), or switch to **All** to browse across folders.
- Find handoffs by typing words that appear in their title, summary, folder, branch, project, status or tag.
- See every key, status icon and tag in the panel's help, and close the panel from the keyboard (`q` or Escape).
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

- Each normal panel open starts in **+ Subfolders**. Handoffs from descendant folders appear alongside handoffs from the current folder. **This folder** shows only the current folder. Sibling folders appear only in **All**.
- Find filters the list as you type; every word must match. A search with no match in the scope says how many match in **All**.
- **All** includes older snapshots from the same session and saved handoffs whose source folder cannot be determined. Each snapshot can be opened on its own.
- Selecting a handoff displays the entire document. **Resume** uses that snapshot even if a newer handoff exists from the same session.
- Moving a handoff to Trash removes that snapshot from every scope. Other snapshots from the same session remain available.
- A newly written handoff, whether manual or cache-triggered, appears under its source folder the next time the panel is opened.

## 3. User Journey

- **I write a handoff before stepping away.**
  - I can write it now from the band or set Pilot Light to save it before the cache expires.

- **I open Handoffs when I come back.**
  - **+ Subfolders** shows the handoffs from my current folder and its subfolders, newest first.
  - If I was working elsewhere, I switch to **All**, or press `f` and type what I remember.

- **I select a handoff and read it.**
  - The panel shows the full document so I can read the decisions, open items, and next steps.
  - I can return to the list and open a different snapshot.

- **I decide what to do with the selected handoff.**
  - **Resume** picks up the work in this session. **Copy path** gives me a reference I can use elsewhere.
  - I can move an obsolete handoff to Trash and keep browsing the list.
