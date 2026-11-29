/** What `stats --json` prints: the stats panel draws it as it came. */
export type Tally = { flagged: number; fixed: number; silenced: number }

export type Stats = {
  days: number
  /** The project root, or null for every project. */
  project: string | null
  totals: Tally & { unresolved: number }
  checks: Record<string, Tally>
  recent: { day: string; event: 'fixed' | 'silenced'; who: string; change: string }[]
  most_flagged: { path: string; count: number }[]
  history: string
}

export type StatsScope = 'project' | 'all'

/** The stats panel: which history it shows, and what the last load came to. */
export type StatsView = {
  scope: StatsScope
  days: number
  isLoading: boolean
  stats?: Stats
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    'code-guard': { stats: Shaped<StatsView> }
  }
}
