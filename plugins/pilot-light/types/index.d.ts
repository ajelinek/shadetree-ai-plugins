export type Window = { pct: number; resetsAt?: number }

export type Usage = { ctx?: number; five?: Window; seven?: Window }

/** The main thread's cache clock: when its last request started, and for how long it holds. */
export type CacheClock = { at: number; ttlMs: number; isGuess: boolean }

export type ModeKind = 'off' | 'warm' | 'handoff' | 'both'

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
    }
  }
}
