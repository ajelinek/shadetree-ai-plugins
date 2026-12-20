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

/** The settings, as <home>/config.json holds them (defaults filled); changed with /pilot set. */
export type Options = {
  coldConfirm: ColdConfirm
  cacheTaxTokens: number
  defaultMode: ModeKind
  /** Write a handoff once the 5-hour or 7-day limit reaches this % used; 0 turns it off. */
  limitHandoff: number
  /** In Handoff and Both modes, write a handoff once the conversation has sat idle this many minutes; 0 turns it off. */
  idleHandoffMinutes: number
}

/**
 * Why a handoff was written: the cache was about to expire, the conversation sat idle, the person asked,
 * or a usage limit was near. An expiry or idle handoff is automatic: the next one is its next version.
 */
export type HandoffTrigger = 'expiry' | 'idle' | 'asked' | 'limit'

/** The usage windows a limit handoff watches. */
export type LimitKind = 'five' | 'seven'

export type Mode = {
  kind: ModeKind
  /** Keep-warm window in hours (warm, both). */
  hours: number
  /** When keep-warm ends, ms; absent unless warm or both. */
  until?: number
  pings: number
  tokensRead: number
  tokensWritten: number
  /** The cache.at a handoff (of any kind) was written for; a keep-warm ping carries it forward. */
  handoffFor?: number
  /** The cache.at an automatic handoff (idle, expiry) was written for, so one idle stretch writes one; a ping carries it forward. One asked for doesn't count. */
  autoFor?: number
  handoffPath?: string
  /** When handoffPath's fork began: one begun since the cache's last touch covers the whole conversation. */
  handoffAt?: number
  /** When the last keep-warm ping renewed the cache. */
  pingedAt?: number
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

/** One handoff file, as the panel lists it: state/handoffs/YYYY-MM/<name>.md in the plugin home. */
export type Handoff = {
  path: string
  name: string
  slug: string
  /** The document's first `#` heading, else the slug. */
  title: string
  status: SessionStatus
  /** When it was written, ms: its stamp, else its file name. */
  writtenAt: number
  /** The folder it was written from; absent for a file with no stamp (folder unknown). */
  cwd?: string
  /** Its repository's root (the main checkout's, for a worktree), which scopes go by; absent outside a repository and in older files. */
  root?: string
  project?: string
  branch?: string
  sessionId?: string
  /** Written before the cache expired, while idle, when asked, or near a usage limit. */
  trigger?: HandoffTrigger
  /** An automatic handoff's version: 1 for its conversation's first, one more for each after it. The newest few are kept and listed as one row. */
  version?: number
  /** Why the status (the model's own line). */
  reason?: string
  goal?: string
  lastStep?: string
  nextStep?: string
}

/** Which handoffs the panel lists: this folder only, this folder and its subfolders, or every folder. */
export type HandoffScope = 'folder' | 'tree' | 'all'

/** The Handoffs pane's view: the scope, the search, whether the find field or the help shows, and the document open. */
export type HandoffsView = {
  scope: HandoffScope
  /** Search words; '' lists everything in scope. */
  query: string
  /** The find field is shown (and takes the typing). */
  isSearchOpen: boolean
  /** The keys-and-symbols help replaces the list or document. */
  isHelpOpen: boolean
  openPath?: string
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
      /** A handoff asked for now is being written: the band's ✎ H shows it. */
      writing: boolean
      /** Every handoff file, read when the panel opens or one is written or deleted. */
      handoffs: Shaped<Handoff[]>
      /** The Handoffs pane's view. */
      view: Shaped<HandoffsView>
      /** The handoff path this session resumed from, so the chip stops offering it. */
      resumed: string
      /** The task list's done/total, for the handoff prompt. */
      tasks: Shaped<{ done: number; total: number } | null>
      /** Each usage window's reset time (0 when unknown) a limit handoff was tried for, so a window gets one. */
      limitFor: Shaped<Partial<Record<LimitKind, number>>>
    }
  }
}
