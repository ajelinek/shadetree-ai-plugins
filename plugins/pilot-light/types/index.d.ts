export type Window = { pct: number; resetsAt?: number }

export type Usage = {
  ctx?: number
  /** ctx is a local estimate (system prompt, tools, memory) until the first reply reports the real fill. */
  ctxIsGuess?: boolean
  /** Input tokens the context holds (the last reply's, or the estimate's): what a cold send re-caches. */
  ctxTokens?: number
  five?: Window
  seven?: Window
}

/** The main thread's cache clock: when its last request started, and for how long it holds. */
export type CacheClock = { at: number; ttlMs: number; isGuess: boolean }

export type ModeKind = 'off' | 'warm' | 'handoff' | 'both'

export type ColdConfirm = 'ask' | 'warn' | 'off'

export type AlertsOption = 'all' | 'stuck-only' | 'off'

/** The settings, as <home>/config.json holds them (defaults filled); changed with /pilot set. */
export type Options = {
  coldConfirm: ColdConfirm
  cacheTaxTokens: number
  defaultMode: ModeKind
  /** Open the hub at session start (only where it docks). */
  hubAtStart: boolean
  alerts: AlertsOption
  /** Same-failure count that means Stuck. */
  stuckFailures: number
  /** Working with no tool finishing for this long (minutes) means Stuck. */
  stuckMinutes: number
  /** Keep the cache warm while a session waits on you. */
  warmWhileWaiting: boolean
}

export type Mode = {
  kind: ModeKind
  /** Keep-warm window in hours (warm, both). */
  hours: number
  /** When keep-warm ends, ms; absent unless warm or both. */
  until?: number
  pings: number
  tokensRead: number
  tokensWritten: number
  /** The cache.at a handoff was written for, so one idle stretch writes one. */
  handoffFor?: number
  handoffPath?: string
  note?: string
}

export type SessionStatus = 'complete' | 'incomplete' | 'blocked' | 'unknown'

/** The frontmatter of a handoff document, as the fork writes it. */
export type HandoffHead = {
  slug: string
  status: Exclude<SessionStatus, 'unknown'>
  reason?: string
  goal?: string
  lastStep?: string
  nextStep?: string
  open: string[]
  files: string[]
  suggestedSkills: string[]
}

export type SessionSurface = 'desktop' | 'cli'

export type LiveState = 'working' | 'idle' | 'waiting' | 'ended'

/** What the session is doing now, written by its own hooks (schemaVersion 2). */
export type Live = {
  state: LiveState
  /** When `state` last changed, ISO. */
  since: string
  /** The current tool and its short target, while one runs. */
  tool?: string
  /** When a tool last finished, ISO: Working with none for stuckMinutes is Stuck. */
  toolAt?: string
  agents?: { running: number; failing?: string }
}

/** A question or permission the session waits on; present only while `live.state` is waiting. */
export type WaitingOn = {
  kind: 'permission' | 'question'
  toolUseId: string
  text: string
  /** The question's option labels (question only). */
  options?: string[]
  since: string
}

export type ErrorStreak = { tool: string; key: string; count: number; last?: string }

/** A rate-limit stop and when it lifts. */
export type Limit = { kind: '5h' | '7d'; resetsAt: string }

/** One session's tracker record: state/sessions/YYYY-MM/<id>.json in the plugin home. */
export type SessionRecord = {
  schemaVersion: number
  id: string
  cwd: string
  projectRoot: string
  project: string
  branch?: string
  title?: string
  startedAt: string
  lastActiveAt: string
  turns: number
  filesTouched: string[]
  tasks?: { done: number; total: number }
  status: SessionStatus
  statusReason?: string
  goal?: string
  lastStep?: string
  nextStep?: string
  open?: string[]
  handoffFiles?: string[]
  slug?: string
  handoffPath?: string
  handoffAt?: string
  resumedFrom?: string
  dismissed?: boolean
  // schemaVersion 2 (the hub): all optional, so a v1 record still reads.
  surface?: SessionSurface
  pid?: number
  /** Heartbeat, every 15 s while the process runs; older than 60 s reads as Ended. */
  beatAt?: string
  live?: Live
  waitingOn?: WaitingOn
  errorStreak?: ErrorStreak
  limit?: Limit
  /** The main thread's cache clock, copied from the band's. */
  cache?: { at: string; ttlMs: number }
  /** This session's token total. */
  spend?: { tokensIn: number; tokensOut: number }
  endedAt?: string
  snoozedUntil?: string
  /** Snoozed until the hub group changes; the owner clears it then. */
  snoozeUntilChange?: boolean
}

/** A hub group, by the status rules (§5 of the hub design). */
export type HubGroup = 'needs' | 'stuck' | 'paused' | 'working' | 'ready' | 'idle' | 'ended'

/** A desktop session without pilot-light, from the desktop session list: a plain row. */
export type PlainSession = { id: string; title: string; project: string; isRunning: boolean; link?: string }

/** What the hub pane reads: the records snapshot, read every 5 s while it is open. */
export type HubSnapshot = {
  records: SessionRecord[]
  /** Desktop sessions with no record (list_sessions), and the links of all of them by id. */
  plain: PlainSession[]
  links: Record<string, string>
  /** When the snapshot was read, ms; 0 before the first read. */
  readAt: number
}

/** An answer the hub sent, shown as pending until the target picks it up. */
export type SentAnswer = { kind: string; toolUseId?: string; at: number }

/** The hub pane's view state. */
export type HubView = {
  /** The expanded row's session id. */
  openId?: string
  /** The session whose Details view is shown instead of the list. */
  detailsId?: string
  showReady: boolean
  sent: Record<string, SentAnswer>
  /** Archived ids an Undo can bring back until `until` (ms). */
  undo?: { ids: string[]; until: number }
}

declare module 'claude-code' {
  interface PluginState {
    'pilot-light': {
      usage: Shaped<Usage>
      cache: Shaped<CacheClock | null>
      mode: Shaped<Mode>
      tick: number
      /** Whether this session's mode was seeded from the defaultMode option (a reload doesn't reseed). */
      seeded: boolean
      /** This session's tracker record. */
      record: Shaped<SessionRecord | null>
      /** The band chip's record: this project's last handoff from another session. */
      chip: Shaped<SessionRecord | null>
      /** /where results by their output text, so each CommandOutput card draws its own rows. */
      where: Shaped<Record<string, SessionRecord[]>>
      /** The hub's records snapshot. */
      hub: Shaped<HubSnapshot>
      /** The hub pane's view state: open row, details, Ready shown, sent answers, archive undo. */
      hubView: Shaped<HubView>
    }
  }
}
