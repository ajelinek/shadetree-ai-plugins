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

/** The userConfig options, as register(on, options) receives them. */
export type Options = { coldConfirm: ColdConfirm; cacheTaxTokens: number; defaultMode: ModeKind }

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

declare module 'claude-code' {
  interface PluginState {
    'pilot-light': {
      usage: Shaped<Usage>
      cache: Shaped<CacheClock | null>
      mode: Shaped<Mode>
      tick: number
      /** Whether this session's mode was seeded from the defaultMode option (a reload doesn't reseed). */
      seeded: boolean
    }
  }
}
